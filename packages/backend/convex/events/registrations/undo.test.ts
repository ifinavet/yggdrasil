import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	countRegistrationsForEvent,
	DAY_IN_MS,
	type EventOverrides,
	endUndoWindow,
	getRefusalMessage,
	getRegistrationStatus,
	HOUR_IN_MS,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertStudent,
	insertUser,
	listScheduledRecipients,
	loadEventRegistrations,
	setup,
	sumPoints,
	type TestUser,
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

async function createFullEvent({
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

type World = Awaited<ReturnType<typeof createFullEvent>>;

const leave = ({ t, leavingId }: World, as: TestUser) =>
	asUser(t, as).mutation(unregister, { id: leavingId });

function listRegistrationLog({ t, eventId }: World) {
	return t.run((ctx) =>
		ctx.db
			.query("registrationLog")
			.withIndex("by_eventId_and_at", (q) => q.eq("eventId", eventId))
			.collect(),
	);
}

function getEventStats({ t, eventId }: World) {
	return t.run((ctx) =>
		ctx.db
			.query("eventStats")
			.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
			.unique(),
	);
}

describe("undoing an unregistration", () => {
	it("hides the registration and brings it back with its place and note", async () => {
		const world = await createFullEvent();
		const { t, eventId, leaving, leavingId, organizer } = world;
		await t.run((ctx) => ctx.db.patch(leavingId, { note: "Vegetar" }));
		const fetchSummary = () =>
			asUser(t, leaving).query(getEventRegistrationSummary, { eventIdentifier: eventId });
		const list = () => asUser(t, organizer).query(getByEventId, { eventIdentifier: eventId });
		const originalViews = [await fetchSummary(), await list()];

		const { deletionId } = await leave(world, leaving);
		expect(await fetchSummary()).toMatchObject({ registeredCount: 0, ownRegistration: null });
		expect((await list()).registered).toEqual([]);

		await asUser(t, leaving).mutation(undo, { deletionId });
		expect([await fetchSummary(), await list()]).toEqual(originalViews);
	});

	it.each(["registered", "pending", "waitlist"] as const)(
		"erases the note of a %s student after the window",
		async (status) => {
			const world = await createFullEvent({ status });
			const { t, leaving, leavingId } = world;
			await t.run((ctx) => ctx.db.patch(leavingId, { note: "Nøtteallergi" }));
			const note = () => t.run(async (ctx) => (await ctx.db.get(leavingId))?.note);

			await leave(world, leaving);
			expect(await note()).toBe("Nøtteallergi");
			await endUndoWindow(t);

			expect(await note()).toBeNull();
		},
	);

	it("keeps the note after an undo", async () => {
		const world = await createFullEvent();
		const { t, leaving, leavingId } = world;
		await t.run((ctx) => ctx.db.patch(leavingId, { note: "Nøtteallergi" }));

		const { deletionId } = await leave(world, leaving);
		await asUser(t, leaving).mutation(undo, { deletionId });
		await endUndoWindow(t);

		expect(await t.run(async (ctx) => (await ctx.db.get(leavingId))?.note)).toBe("Nøtteallergi");
	});

	it("keeps the seat until the window ends, and gives it to nobody after an undo", async () => {
		const world = await createFullEvent();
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
		const world = await createFullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, leaving, studentId, waiting, wait } = world;
		const waitingId = await wait(waiting);
		const { deletionId } = await leave(world, leaving);
		await asUser(t, leaving).mutation(undo, { deletionId });

		await t.mutation(internal.deletions.mutations.runConsequences, { deletionId });

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await sumPoints(t, studentId)).toBe(0);
	});

	it("puts someone who registers in the window on the waitlist, and offers them the seat after it", async () => {
		const world = await createFullEvent();
		const { t, eventId, leaving, waiting } = world;
		await leave(world, leaving);

		expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("waitlist");
		await endUndoWindow(t);

		const [registration] = await loadEventRegistrations(t, eventId);
		expect(registration).toMatchObject({ userId: waiting._id, status: "pending" });
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"venter@example.com",
		]);
	});

	it("does not hand the seat out when the waitlist is processed in the window", async () => {
		const world = await createFullEvent();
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
		const world = await createFullEvent();
		const { t, eventId, leaving, waiting } = world;
		await leave(world, leaving);
		vi.setSystemTime(Date.now() + UNDO_WINDOW_MS + 1000);

		expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("registered");
	});

	it("lets the same student register again in the window, and then refuses the undo", async () => {
		const world = await createFullEvent();
		const { t, eventId, leaving } = world;
		const { deletionId } = await leave(world, leaving);

		expect(await asUser(t, leaving).mutation(register, { eventId })).toBe("registered");
		expect(await getRefusalMessage(asUser(t, leaving).mutation(undo, { deletionId }))).toBe(
			"Påmeldingen kan ikke gjenopprettes, for det finnes allerede en ny.",
		);
		await endUndoWindow(t);
		expect(await countRegistrationsForEvent(t, eventId)).toBe(1);
	});

	it("does not count a returning student's old seat for others", async () => {
		const world = await createFullEvent({ participationLimit: 2 });
		const { t, eventId, leaving, waiting } = world;
		await leave(world, leaving);
		await asUser(t, leaving).mutation(register, { eventId });

		expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("registered");
	});

	it("brings back an offered seat that can still be accepted", async () => {
		const world = await createFullEvent({ status: "pending" });
		const { t, leaving, leavingId, waiting, wait } = world;
		await wait(waiting);

		const { deletionId } = await leave(world, leaving);
		await asUser(t, leaving).mutation(undo, { deletionId });
		await asUser(t, leaving).mutation(acceptPendingRegistration, { id: leavingId });

		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
	});

	it("brings a waitlisted student back to the same place in line", async () => {
		const world = await createFullEvent({ status: "waitlist" });
		const { t, eventId, leaving, waiting, organizer, wait } = world;
		await insertRegistration(t, eventId, organizer._id, "registered");
		await wait(waiting);

		const { deletionId } = await leave(world, leaving);
		await asUser(t, leaving).mutation(undo, { deletionId });

		const summary = await asUser(t, leaving).query(getEventRegistrationSummary, {
			eventIdentifier: eventId,
		});
		expect(summary.ownWaitlistPosition).toBe(1);
	});

	it("lets organizers undo any unregistration, and nobody else but the owner", async () => {
		const world = await createFullEvent();
		const { t, leaving, leavingId, waiting, organizer } = world;
		const { deletionId } = await leave(world, organizer);

		expect(await getRefusalMessage(asUser(t, waiting).mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);
		expect(await getRegistrationStatus(t, leavingId)).toBeNull();
		await asUser(t, leaving).mutation(undo, { deletionId });
		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
	});

	it("refuses when the event is gone", async () => {
		const world = await createFullEvent();
		const { t, eventId, leaving } = world;
		const { deletionId } = await leave(world, leaving);
		await t.run((ctx) => ctx.db.delete(eventId));

		expect(await getRefusalMessage(asUser(t, leaving).mutation(undo, { deletionId }))).toBe(
			"Arrangementet finnes ikke lenger.",
		);
	});

	it("restores after the window only while there is room", async () => {
		const world = await createFullEvent();
		const { t, leaving, leavingId, waiting, wait } = world;
		const waitingId = await wait(waiting);
		const { deletionId } = await leave(world, leaving);
		await endUndoWindow(t);

		expect(await getRefusalMessage(t.mutation(restore, { deletionId }))).toBe(
			"Arrangementet er fullt, så påmeldingen kan ikke gjenopprettes.",
		);
		await t.run((ctx) => ctx.db.delete(waitingId));
		await t.mutation(restore, { deletionId });
		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
	});
});

describe("seats that change hands in the window", () => {
	it("never brings back more people than there is room for", async () => {
		const world = await createFullEvent({ participationLimit: 2 });
		const { t, eventId, leaving, waiting, wait } = world;
		const rival = await insertUser(t, "annen@example.com");
		const otherId = await insertRegistration(t, eventId, rival._id, "registered");
		await wait(waiting);
		await wait(await insertUser(t, "venter2@example.com"));
		await asUser(t, rival).mutation(unregister, { id: otherId });
		await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS / 2);
		const first = await leave(world, leaving);
		expect(await asUser(t, leaving).mutation(register, { eventId })).toBe("waitlist");
		vi.advanceTimersByTime(UNDO_WINDOW_MS / 2 + 1);
		await t.finishInProgressScheduledFunctions();
		const restoredRegistration = (await loadEventRegistrations(t, eventId)).find(
			({ userId }) => userId === leaving._id,
		);
		await asUser(t, leaving).mutation(unregister, {
			id: restoredRegistration?._id as Id<"registrations">,
		});

		expect(
			await getRefusalMessage(asUser(t, leaving).mutation(undo, { deletionId: first.deletionId })),
		).toBe("Arrangementet er fullt, så påmeldingen kan ikke gjenopprettes.");
		expect((await loadEventRegistrations(t, eventId)).map(({ status }) => status)).toEqual([
			"pending",
			"pending",
		]);
	});

	it("holds one seat for each person who left when seats are offered", async () => {
		const world = await createFullEvent({ participationLimit: 2 });
		const { t, eventId, leaving, waiting, wait } = world;
		const rival = await insertUser(t, "annen@example.com");
		const otherId = await insertRegistration(t, eventId, rival._id, "registered");
		const waitingId = await wait(waiting);
		const lastId = await wait(await insertUser(t, "venter2@example.com"));

		await leave(world, leaving);
		await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS / 2);
		const { deletionId } = await asUser(t, rival).mutation(unregister, { id: otherId });
		vi.advanceTimersByTime(UNDO_WINDOW_MS / 2 + 1);
		await t.finishInProgressScheduledFunctions();
		await asUser(t, rival).mutation(undo, { deletionId });

		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
		expect(await getRegistrationStatus(t, lastId)).toBe("waitlist");
		expect(await getRegistrationStatus(t, otherId)).toBe("registered");
	});

	it("holds no seat for someone who left the waitlist", async () => {
		const world = await createFullEvent({ status: "waitlist" });
		const { t, eventId, leaving, waiting } = world;
		await leave(world, leaving);

		expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("registered");
	});

	it("offers a seat that became free while the only one waiting was away", async () => {
		const world = await createFullEvent();
		const { t, leaving, waiting, wait } = world;
		const waitingId = await wait(waiting);
		await leave(world, leaving);
		await vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS / 2);
		const { deletionId } = await asUser(t, waiting).mutation(unregister, { id: waitingId });
		vi.advanceTimersByTime(UNDO_WINDOW_MS / 2 + 1);
		await t.finishInProgressScheduledFunctions();

		await asUser(t, waiting).mutation(undo, { deletionId });

		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
	});

	it("still passes the seat on when the job starts a moment early", async () => {
		const world = await createFullEvent();
		const { t, leaving, waiting, wait } = world;
		const waitingId = await wait(waiting);
		const { deletionId, undoUntil } = await leave(world, leaving);
		vi.setSystemTime(undoUntil - 1);

		await t.mutation(internal.deletions.mutations.runConsequences, { deletionId });
		vi.advanceTimersByTime(1);
		await t.finishInProgressScheduledFunctions();

		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
	});

	it("offers no seat after the event has started, but still gives the point", async () => {
		const world = await createFullEvent({ eventStart: Date.now() + UNDO_WINDOW_MS / 2 });
		const { t, leaving, studentId, waiting, wait } = world;
		const waitingId = await wait(waiting);
		await leave(world, leaving);
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
		expect(await sumPoints(t, studentId)).toBe(1);
	});
});

describe("when the waitlist is cleared on the day of the event", () => {
	const buildSameDayStart = () => ({ eventStart: Date.now() + 4 * HOUR_IN_MS });
	const clearWaitlists = ({ t }: World) =>
		t.mutation(internal.events.waitlist.mutations.clearUnseatedRegistrations, {});

	it("does not announce a seat that can still go back to its owner", async () => {
		const world = await createFullEvent(buildSameDayStart());
		const { t, leaving, leavingId, waiting, wait } = world;
		const waitingId = await wait(waiting);
		const { deletionId } = await leave(world, leaving);

		await clearWaitlists(world);
		await asUser(t, leaving).mutation(undo, { deletionId });
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, leavingId)).toBe("registered");
		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendOpenSeatEmail")).toEqual([]);
	});

	it("clears the waitlist after the window when the seat was not taken back", async () => {
		const world = await createFullEvent(buildSameDayStart());
		const { t, eventId, leaving, waiting, wait } = world;
		await wait(waiting);
		await leave(world, leaving);

		await clearWaitlists(world);
		expect(await countRegistrationsForEvent(t, eventId)).toBe(1);
		await endUndoWindow(t);

		expect(await countRegistrationsForEvent(t, eventId)).toBe(0);
		expect(await listScheduledRecipients(t, "sendOpenSeatEmail")).toEqual(["venter@example.com"]);
	});

	it("announces only the seats nobody can take back", async () => {
		const world = await createFullEvent({ ...buildSameDayStart(), participationLimit: 3 });
		const { t, waiting, leaving, wait } = world;
		await wait(waiting);
		await leave(world, leaving);

		await clearWaitlists(world);

		const seats = await t.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect())
				.filter(({ name }) => name.includes("sendOpenSeatEmail"))
				.map(({ args }) => args[0].availableSeats),
		);
		expect(seats).toEqual([2]);
		await endUndoWindow(t);
	});

	it.each(["waitlist", "pending"] as const)(
		"does not bring a %s registration back to a list that is gone",
		async (status) => {
			const world = await createFullEvent({
				...buildSameDayStart(),
				participationLimit: 2,
				status,
			});
			const { t, eventId, leaving, waiting } = world;
			const { deletionId } = await leave(world, leaving);

			await clearWaitlists(world);

			expect(await getRefusalMessage(asUser(t, leaving).mutation(undo, { deletionId }))).toBe(
				"Ventelisten er tømt i mellomtiden, så påmeldingen kan ikke gjenopprettes.",
			);
			expect(await asUser(t, waiting).mutation(register, { eventId })).toBe("registered");
			await endUndoWindow(t);
		},
	);
});

describe("the point for leaving less than 24 hours before the start", () => {
	const SHORT_LEAD_MS = DAY_IN_MS - 1000;

	it("waits for the window, and is not given after an undo", async () => {
		const world = await createFullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, leaving, studentId } = world;

		const first = await leave(world, leaving);
		expect(await sumPoints(t, studentId)).toBe(0);
		await asUser(t, leaving).mutation(undo, { deletionId: first.deletionId });
		await endUndoWindow(t);
		expect(await sumPoints(t, studentId)).toBe(0);

		await leave(world, leaving);
		await endUndoWindow(t);
		expect(await sumPoints(t, studentId)).toBe(1);
	});

	it("is not given to someone who takes the seat back by registering again", async () => {
		const world = await createFullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, eventId, leaving, studentId } = world;
		await leave(world, leaving);
		expect(await asUser(t, leaving).mutation(register, { eventId })).toBe("registered");
		await endUndoWindow(t);

		expect(await countRegistrationsForEvent(t, eventId)).toBe(1);
		expect(await sumPoints(t, studentId)).toBe(0);
	});

	it("is given to someone who only comes back to the waitlist", async () => {
		const world = await createFullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, eventId, leaving, studentId, waiting, wait } = world;
		await wait(waiting);
		await leave(world, leaving);
		expect(await asUser(t, leaving).mutation(register, { eventId })).toBe("waitlist");
		await endUndoWindow(t);

		expect(await sumPoints(t, studentId)).toBe(1);
	});

	it("is not given for turning down an offered seat", async () => {
		const world = await createFullEvent({ status: "pending", eventStart: Date.now() + HOUR_IN_MS });
		await leave(world, world.leaving);
		await endUndoWindow(world.t);
		expect(await sumPoints(world.t, world.studentId)).toBe(0);
	});

	it("goes by when the student left, not by when the job runs", async () => {
		const world = await createFullEvent({
			eventStart: Date.now() + DAY_IN_MS + UNDO_WINDOW_MS / 2,
		});
		await leave(world, world.leaving);
		await endUndoWindow(world.t);
		expect(await sumPoints(world.t, world.studentId)).toBe(0);

		const late = await createFullEvent({ eventStart: Date.now() + SHORT_LEAD_MS });
		await leave(late, late.leaving);
		await endUndoWindow(late.t);
		expect(await sumPoints(late.t, late.studentId)).toBe(1);
	});
});

describe("the registration log", () => {
	it("records the unregistration at once and forgets it when it is undone", async () => {
		const world = await createFullEvent({ eventStart: Date.now() + HOUR_IN_MS });
		const { t, leaving } = world;

		const { deletionId } = await leave(world, leaving);
		expect(await listRegistrationLog(world)).toMatchObject([
			{ userId: leaving._id, change: "unregistered", fromStatus: "registered" },
		]);
		expect(await getEventStats(world)).toMatchObject({ registered: 0, lateUnregistrations: 1 });

		await asUser(t, leaving).mutation(undo, { deletionId });
		expect(await listRegistrationLog(world)).toEqual([]);
		expect(await getEventStats(world)).toMatchObject({ registered: 1, lateUnregistrations: 0 });
	});

	it("keeps earlier unregistrations", async () => {
		const world = await createFullEvent();
		const { t, eventId, leaving } = world;
		await leave(world, leaving);
		await endUndoWindow(t);
		await asUser(t, leaving).mutation(register, { eventId });
		const [again] = await loadEventRegistrations(t, eventId);
		const { deletionId } = await asUser(t, leaving).mutation(unregister, {
			id: again?._id as Id<"registrations">,
		});

		await asUser(t, leaving).mutation(undo, { deletionId });

		expect((await listRegistrationLog(world)).map(({ change }) => change)).toEqual([
			"unregistered",
			"registered",
		]);
	});
});
