import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	countRegistrationsForEvent,
	DAY_IN_MS,
	type EventOverrides,
	endUndoWindow,
	getRegistrationStatus,
	HOUR_IN_MS,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertStudent,
	insertUser,
	listScheduledRecipients,
	refusalMessageFrom,
	registrationsForEvent,
	setup,
	type TestUser,
	totalPointsFor,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";

const { register, unregister, acceptPendingRegistration } = api.events.registrations.mutations;
const { getByEventId, getEventRegistrationSummary } = api.events.registrations.queries;
const { undo } = api.deletions.mutations;
const { restore } = internal.deletions.mutations;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2027-02-01T12:00:00Z"));
});

afterEach(() => {
	vi.useRealTimers();
});

async function fullEvent({
	status = "registered",
	...overrides
}: EventOverrides & { status?: Doc<"registrations">["status"] } = {}) {
	const { t, companyId } = await setup();
	const eventId = await insertEvent(t, companyId, {
		participationLimit: 1,
		eventStart: Date.now() + 2 * DAY_IN_MS,
		...overrides,
	});
	const leaving = await insertUser(t, "gar@example.com");
	const studentId = await insertStudent(t, leaving._id);
	const leavingId = await insertRegistration(t, eventId, leaving._id, status);
	const waiting = await insertUser(t, "venter@example.com");
	const organizer = await insertUser(t, "arrangor@example.com");
	await insertOrganizer(t, eventId, organizer._id);
	const wait = (user: TestUser) =>
		insertRegistration(t, eventId, user._id, "waitlist", Date.now() + 1);
	return { t, eventId, leaving, leavingId, studentId, waiting, organizer, wait };
}

type World = Awaited<ReturnType<typeof fullEvent>>;

const leave = ({ t, leavingId }: World, as: TestUser) =>
	asUser(t, as).mutation(unregister, { id: leavingId });

function logFor({ t, eventId }: World) {
	return t.run((ctx) =>
		ctx.db
			.query("registrationLog")
			.withIndex("by_eventId_and_at", (q) => q.eq("eventId", eventId))
			.collect(),
	);
}

function statsFor({ t, eventId }: World) {
	return t.run((ctx) =>
		ctx.db
			.query("eventStats")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.unique(),
	);
}

describe("undoing an unregistration", () => {
	it("hides the registration and brings it back with its place and note", async () => {
		const world = await fullEvent();
		const { t, eventId, leaving, leavingId, organizer } = world;
		await t.run((ctx) => ctx.db.patch(leavingId, { note: "Vegetar" }));
		const summary = () =>
			asUser(t, leaving).query(getEventRegistrationSummary, { eventIdentifier: eventId });
		const list = () => asUser(t, organizer).query(getByEventId, { eventIdentifier: eventId });
		const before = [await summary(), await list()];

		const { deletionId } = await leave(world, leaving);
		expect(await summary()).toMatchObject({ registeredCount: 0, ownRegistration: null });
		expect((await list()).registered).toEqual([]);

		await asUser(t, leaving).mutation(undo, { deletionId });
		expect([await summary(), await list()]).toEqual(before);
	});

	it("keeps the seat until the window ends, and gives it to nobody after an undo", async () => {
		const world = await fullEvent();
		const { t, leaving, leavingId, waiting, wait } = world;
		const waitingId = await wait(waiting);

		const { deletionId } = await leave(world, leaving);
		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		await asUser(t, leaving).mutation(undo, { deletionId });
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});

	it("does not let the job do anything when it runs after an undo", async () => {
		const world = await fullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, leaving, studentId, waiting, wait } = world;
		const waitingId = await wait(waiting);
		const { deletionId } = await leave(world, leaving);
		await asUser(t, leaving).mutation(undo, { deletionId });

		await t.mutation(internal.deletions.mutations.runConsequences, { deletionId });

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await totalPointsFor(t, studentId)).toBe(0);
	});

	it("puts someone who registers in the window on the waitlist, and offers them the seat after it", async () => {
		const world = await fullEvent();
		const { t, eventId, leaving, waiting } = world;
		await leave(world, leaving);

		expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("waitlist");
		await endUndoWindow(t);

		const [registration] = await registrationsForEvent(t, eventId);
		expect(registration).toMatchObject({ userId: waiting._id, status: "pending" });
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"venter@example.com",
		]);
	});

	it("does not hand the seat out when the waitlist is processed in the window", async () => {
		const world = await fullEvent();
		const { t, eventId, leaving, waiting } = world;
		const waitingId = await insertRegistration(
			t,
			eventId,
			waiting._id,
			"pending",
			Date.now() - 2 * DAY_IN_MS,
		);
		await leave(world, leaving);

		await t.mutation(internal.events.waitlist.mutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
	});

	it("gives the seat to the first registrant when the window has passed", async () => {
		const world = await fullEvent();
		const { t, eventId, leaving, waiting } = world;
		await leave(world, leaving);
		vi.setSystemTime(Date.now() + UNDO_WINDOW_MS + 1000);

		expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("registered");
	});

	it("lets the same student register again in the window, and then refuses the undo", async () => {
		const world = await fullEvent();
		const { t, eventId, leaving } = world;
		const { deletionId } = await leave(world, leaving);

		expect(await asUser(t, leaving).mutation(register, { eventId })).toBe("registered");
		expect(await refusalMessageFrom(asUser(t, leaving).mutation(undo, { deletionId }))).toBe(
			"Påmeldingen kan ikke gjenopprettes, for det finnes allerede en ny.",
		);
		await endUndoWindow(t);
		expect(await countRegistrationsForEvent(t, eventId)).toBe(1);
	});

	it("does not count a returning student's old seat for others", async () => {
		const world = await fullEvent({ participationLimit: 2 });
		const { t, eventId, leaving, waiting } = world;
		await leave(world, leaving);
		await asUser(t, leaving).mutation(register, { eventId });

		expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("registered");
	});

	it("brings back an offered seat that can still be accepted", async () => {
		const world = await fullEvent({ status: "pending" });
		const { t, leaving, leavingId, waiting, wait } = world;
		await wait(waiting);

		const { deletionId } = await leave(world, leaving);
		await asUser(t, leaving).mutation(undo, { deletionId });
		await asUser(t, leaving).mutation(acceptPendingRegistration, { id: leavingId });

		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
	});

	it("brings a waitlisted student back to the same place in line", async () => {
		const world = await fullEvent({ status: "waitlist" });
		const { t, eventId, leaving, waiting, wait } = world;
		await wait(waiting);

		const { deletionId } = await leave(world, leaving);
		await asUser(t, leaving).mutation(undo, { deletionId });

		const summary = await asUser(t, leaving).query(getEventRegistrationSummary, {
			eventIdentifier: eventId,
		});
		expect(summary.ownWaitlistPosition).toBe(1);
	});

	it("lets organizers undo any unregistration, and nobody else but the owner", async () => {
		const world = await fullEvent();
		const { t, leaving, leavingId, waiting, organizer } = world;
		const { deletionId } = await leave(world, organizer);

		expect(await refusalMessageFrom(asUser(t, waiting).mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);
		expect(await getRegistrationStatus(t, leavingId)).toBeNull();
		await asUser(t, leaving).mutation(undo, { deletionId });
		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
	});

	it("refuses when the event is gone", async () => {
		const world = await fullEvent();
		const { t, eventId, leaving } = world;
		const { deletionId } = await leave(world, leaving);
		await t.run((ctx) => ctx.db.delete(eventId));

		expect(await refusalMessageFrom(asUser(t, leaving).mutation(undo, { deletionId }))).toBe(
			"Arrangementet finnes ikke lenger.",
		);
	});

	it("restores after the window only while there is room", async () => {
		const world = await fullEvent();
		const { t, leaving, leavingId, waiting, wait } = world;
		const waitingId = await wait(waiting);
		const { deletionId } = await leave(world, leaving);
		await endUndoWindow(t);

		expect(await refusalMessageFrom(t.mutation(restore, { deletionId }))).toBe(
			"Plassen er gitt videre.",
		);
		await t.run((ctx) => ctx.db.delete(waitingId));
		await t.mutation(restore, { deletionId });
		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
	});
});

describe("the point for leaving less than 24 hours before the start", () => {
	const START_SOON = DAY_IN_MS - 1000;

	it("waits for the window, and is not given after an undo", async () => {
		const world = await fullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, leaving, studentId } = world;

		const first = await leave(world, leaving);
		expect(await totalPointsFor(t, studentId)).toBe(0);
		await asUser(t, leaving).mutation(undo, { deletionId: first.deletionId });
		await endUndoWindow(t);
		expect(await totalPointsFor(t, studentId)).toBe(0);

		await leave(world, leaving);
		await endUndoWindow(t);
		expect(await totalPointsFor(t, studentId)).toBe(1);
	});

	it("goes by when the student left, not by when the job runs", async () => {
		const world = await fullEvent({ eventStart: Date.now() + DAY_IN_MS + UNDO_WINDOW_MS / 2 });
		await leave(world, world.leaving);
		await endUndoWindow(world.t);
		expect(await totalPointsFor(world.t, world.studentId)).toBe(0);

		const late = await fullEvent({ eventStart: Date.now() + START_SOON });
		await leave(late, late.leaving);
		await endUndoWindow(late.t);
		expect(await totalPointsFor(late.t, late.studentId)).toBe(1);
	});
});

describe("the registration log", () => {
	it("records the unregistration at once and forgets it when it is undone", async () => {
		const world = await fullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, leaving } = world;

		const { deletionId } = await leave(world, leaving);
		expect(await logFor(world)).toMatchObject([
			{ userId: leaving._id, change: "unregistered", fromStatus: "registered" },
		]);
		expect(await statsFor(world)).toMatchObject({ registered: 0, lateUnregistrations: 1 });

		await asUser(t, leaving).mutation(undo, { deletionId });
		expect(await logFor(world)).toEqual([]);
		expect(await statsFor(world)).toMatchObject({ registered: 1, lateUnregistrations: 0 });
	});

	it("keeps earlier unregistrations", async () => {
		const world = await fullEvent();
		const { t, eventId, leaving } = world;
		await leave(world, leaving);
		await endUndoWindow(t);
		await asUser(t, leaving).mutation(register, { eventId });
		const [again] = await registrationsForEvent(t, eventId);
		const { deletionId } = await asUser(t, leaving).mutation(unregister, {
			id: again?._id as Id<"registrations">,
		});

		await asUser(t, leaving).mutation(undo, { deletionId });

		expect((await logFor(world)).map(({ change }) => change)).toEqual([
			"unregistered",
			"registered",
		]);
	});
});
