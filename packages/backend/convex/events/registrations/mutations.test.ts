import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	countRegistrationsForEvent,
	DAY_IN_MS,
	endUndoWindow,
	getRefusalMessage,
	getRegistrationStatus,
	givePoints,
	HOUR_IN_MS,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertStudent,
	insertUser,
	listDelayedPointEmails,
	listPoints,
	listRemovedPoints,
	listScheduledRecipients,
	listStatusEmails,
	loadRegistration,
	setup,
	sumPoints,
	type TestBackend,
	type TestUser,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { trackedEmail } from "../../lib/trackedEmail";

const mutations = api.events.registrations.mutations;

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

async function listRegistrationLog(t: TestBackend, eventId: Id<"events">) {
	return t.run((ctx) =>
		ctx.db
			.query("registrationLog")
			.withIndex("by_eventId_and_at", (q) => q.eq("eventId", eventId))
			.collect(),
	);
}

const UNACCEPTABLE_OFFER_CASES: {
	because: string;
	arrange: (
		t: TestBackend,
		companyId: Id<"companies">,
	) => Promise<{ owner: TestUser; registrationId: Id<"registrations"> }>;
	expectedMessage: string;
}[] = [
	{
		because: "the event has already started",
		arrange: async (t, companyId) => {
			const eventId = await insertEvent(t, companyId, { eventStart: Date.now() - HOUR_IN_MS });
			const owner = await insertUser(t, "eier@example.com");
			const registrationId = await insertRegistration(t, eventId, owner._id, "pending");
			return { owner, registrationId };
		},
		expectedMessage: "allerede startet",
	},
	{
		because: "the seats are already taken",
		arrange: async (t, companyId) => {
			const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
			const seated = await insertUser(t, "sitter@example.com");
			await insertRegistration(t, eventId, seated._id, "registered");
			const owner = await insertUser(t, "eier@example.com");
			const registrationId = await insertRegistration(t, eventId, owner._id, "pending");
			return { owner, registrationId };
		},
		expectedMessage: "er fullt",
	},
	{
		because: "the owner has picked up three points in the meantime",
		arrange: async (t, companyId) => {
			const eventId = await insertEvent(t, companyId);
			const owner = await insertUser(t, "prikket-eier@example.com");
			const studentId = await insertStudent(t, owner._id);
			const registrationId = await insertRegistration(t, eventId, owner._id, "pending");
			await givePoints(t, studentId, 3);
			return { owner, registrationId };
		},
		expectedMessage: "3 eller flere prikker",
	},
	{
		because: "the owner's account has been locked",
		arrange: async (t, companyId) => {
			const eventId = await insertEvent(t, companyId);
			const owner = await insertUser(t, "laast-eier@example.com", { locked: true });
			const registrationId = await insertRegistration(t, eventId, owner._id, "pending");
			return { owner, registrationId };
		},
		expectedMessage: "låst",
	},
];

describe("register", () => {
	it("seats the first registrant", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const student = await insertUser(t, "student@example.com");

		const status = await asUser(t, student).mutation(mutations.register, { eventId });

		expect(status).toBe("registered");
		expect(await countRegistrationsForEvent(t, eventId)).toBe(1);
	});

	it("is a no-op the second time and leaves a single registration", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const student = await insertUser(t, "student@example.com");

		await asUser(t, student).mutation(mutations.register, { eventId });
		const second = await asUser(t, student).mutation(mutations.register, { eventId });

		expect(second).toBeNull();
		expect(await countRegistrationsForEvent(t, eventId)).toBe(1);
	});

	it("waitlists once the participation limit is reached", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const firstStudent = await insertUser(t, "forst@example.com");
		const secondStudent = await insertUser(t, "andre@example.com");

		const first = await asUser(t, firstStudent).mutation(mutations.register, { eventId });
		const second = await asUser(t, secondStudent).mutation(mutations.register, { eventId });

		expect(first).toBe("registered");
		expect(second).toBe("waitlist");
	});

	it("counts pending registrations against the participation limit", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const offered = await insertUser(t, "tilbudt@example.com");
		await insertRegistration(t, eventId, offered._id, "pending");
		const latecomer = await insertUser(t, "sen@example.com");

		const status = await asUser(t, latecomer).mutation(mutations.register, { eventId });

		expect(status).toBe("waitlist");
	});

	it("waitlists a registrant while anyone is waitlisted, even below the limit", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { participationLimit: 10 });
		const waiting = await insertUser(t, "venter@example.com");
		await insertRegistration(t, eventId, waiting._id, "waitlist");
		const newcomer = await insertUser(t, "ny@example.com");

		const status = await asUser(t, newcomer).mutation(mutations.register, { eventId });

		expect(status).toBe("waitlist");
	});

	it("refuses an unauthenticated caller", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);

		const message = await getRefusalMessage(t.mutation(mutations.register, { eventId }));

		expect(message).toContain("innlogget");
		expect(await countRegistrationsForEvent(t, eventId)).toBe(0);
	});

	it("refuses a locked user", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const lockedUser = await insertUser(t, "laast@example.com", { locked: true });

		const message = await getRefusalMessage(
			asUser(t, lockedUser).mutation(mutations.register, { eventId }),
		);

		expect(message).toContain("låst");
		expect(await countRegistrationsForEvent(t, eventId)).toBe(0);
	});

	it("refuses a student with three points", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const student = await insertUser(t, "prikket@example.com");
		const studentId = await insertStudent(t, student._id);
		await givePoints(t, studentId, 3);

		const message = await getRefusalMessage(
			asUser(t, student).mutation(mutations.register, { eventId }),
		);

		expect(message).toContain("3 eller flere prikker");
		expect(await countRegistrationsForEvent(t, eventId)).toBe(0);
	});

	it("allows a student who is still under three points", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const student = await insertUser(t, "toprikker@example.com");
		const studentId = await insertStudent(t, student._id);
		await givePoints(t, studentId, 2);

		const status = await asUser(t, student).mutation(mutations.register, { eventId });

		expect(status).toBe("registered");
	});

	it.each([
		{
			window: "has not opened yet",
			overridesAt: (now: number) => ({ registrationOpens: now + HOUR_IN_MS }),
			expectedMessage: "har ikke åpnet ennå",
		},
		{
			window: "has closed",
			overridesAt: (now: number) => ({
				registrationOpens: now - 2 * DAY_IN_MS,
				eventStart: now - HOUR_IN_MS,
			}),
			expectedMessage: "er stengt",
		},
	])("refuses a registration when the window $window", async ({ overridesAt, expectedMessage }) => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, overridesAt(Date.now()));
		const student = await insertUser(t, "student@example.com");

		const message = await getRefusalMessage(
			asUser(t, student).mutation(mutations.register, { eventId }),
		);

		expect(message).toContain(expectedMessage);
	});

	it.each([
		{
			kind: "an unpublished event",
			overrides: { published: false },
			expectedMessage: "Arrangementet er ikke publisert, så du kan ikke melde deg på.",
		},
		{
			kind: "an event with external registration",
			overrides: { externalEvent: true, externalUrl: "https://example.com/pamelding" },
			expectedMessage:
				"Påmeldingen til dette arrangementet skjer utenfor Navet, så du kan ikke melde deg på her.",
		},
	])("refuses a registration for $kind", async ({ overrides, expectedMessage }) => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, overrides);
		const student = await insertUser(t, "student@example.com");

		const message = await getRefusalMessage(
			asUser(t, student).mutation(mutations.register, { eventId }),
		);

		expect(message).toBe(expectedMessage);
		expect(await countRegistrationsForEvent(t, eventId)).toBe(0);
	});

	it("returns null instead of refusing when an existing registrant calls after the event started", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: Date.now() - 2 * DAY_IN_MS,
			eventStart: Date.now() - HOUR_IN_MS,
		});
		const student = await insertUser(t, "allerede@example.com");
		await insertRegistration(t, eventId, student._id, "registered");

		const status = await asUser(t, student).mutation(mutations.register, { eventId });

		expect(status).toBeNull();
	});

	it("refuses a registration for an event that no longer exists", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		await t.run((ctx) => ctx.db.delete(eventId));
		const student = await insertUser(t, "student@example.com");

		const message = await getRefusalMessage(
			asUser(t, student).mutation(mutations.register, { eventId }),
		);

		expect(message).toContain("ble ikke funnet");
	});
});

describe("acceptPendingRegistration", () => {
	it("turns a pending offer into a seat", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "pending");

		await asUser(t, owner).mutation(mutations.acceptPendingRegistration, { id: registrationId });

		expect(await getRegistrationStatus(t, registrationId)).toBe("registered");
	});

	it("refuses someone who does not own the registration", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "pending");
		const stranger = await insertUser(t, "fremmed@example.com");

		const message = await getRefusalMessage(
			asUser(t, stranger).mutation(mutations.acceptPendingRegistration, { id: registrationId }),
		);

		expect(message).toContain("tilhører ikke deg");
		expect(await getRegistrationStatus(t, registrationId)).toBe("pending");
	});

	it.each(["registered", "waitlist"] as const)("refuses a %s registration", async (status) => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, status);

		const message = await getRefusalMessage(
			asUser(t, owner).mutation(mutations.acceptPendingRegistration, { id: registrationId }),
		);

		expect(message).toContain("Kun ventende påmeldinger kan godtas");
		expect(await getRegistrationStatus(t, registrationId)).toBe(status);
	});

	it.each(UNACCEPTABLE_OFFER_CASES)(
		"refuses an offer because $because",
		async ({ arrange, expectedMessage }) => {
			const { t, companyId } = await setup();
			const { owner, registrationId } = await arrange(t, companyId);

			const message = await getRefusalMessage(
				asUser(t, owner).mutation(mutations.acceptPendingRegistration, { id: registrationId }),
			);

			expect(message).toContain(expectedMessage);
			expect(await getRegistrationStatus(t, registrationId)).toBe("pending");
		},
	);
});

describe("unregister", () => {
	beforeEach(() => {
		vi.useFakeTimers();
	});

	it("lets the owner unregister", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });

		expect(await getRegistrationStatus(t, registrationId)).toBeNull();
	});

	it("lets an event organizer remove somebody else", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const attendee = await insertUser(t, "deltaker@example.com");
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);

		await asUser(t, organizer).mutation(mutations.unregister, { id: registrationId });

		expect(await getRegistrationStatus(t, registrationId)).toBeNull();
	});

	it("refuses a stranger", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");
		const stranger = await insertUser(t, "fremmed@example.com");

		const message = await getRefusalMessage(
			asUser(t, stranger).mutation(mutations.unregister, { id: registrationId }),
		);

		expect(message).toContain("ikke tilgang");
		expect(await getRegistrationStatus(t, registrationId)).toBe("registered");
	});

	it.each(["registered", "pending", "waitlist"] as const)(
		"refuses the owner of a %s registration from the moment the event starts",
		async (status) => {
			const { t, companyId } = await setup();
			const eventStart = Date.now() + HOUR_IN_MS;
			const eventId = await insertEvent(t, companyId, { eventStart });
			const owner = await insertUser(t, "eier@example.com");
			const studentId = await insertStudent(t, owner._id);
			const registrationId = await insertRegistration(t, eventId, owner._id, status);

			vi.setSystemTime(eventStart);
			const message = await getRefusalMessage(
				asUser(t, owner).mutation(mutations.unregister, { id: registrationId }),
			);
			await endUndoWindow(t);

			expect(message).toBe("Arrangementet har startet, så du kan ikke melde deg av.");
			expect(await getRegistrationStatus(t, registrationId)).toBe(status);
			expect(await sumPoints(t, studentId)).toBe(0);
		},
	);

	it("lets an organizer remove somebody after the start without offering the seat", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 1,
			eventStart: Date.now() - HOUR_IN_MS,
		});
		const attendee = await insertUser(t, "deltaker@example.com");
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const waiting = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waiting._id, "waitlist");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);

		await asUser(t, organizer).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, registrationId)).toBeNull();
		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});

	it("offers the freed seat to the longest waiting registrant and emails them", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered", now);
		const firstWaiting = await insertUser(t, "forst-i-ko@example.com");
		const firstWaitingId = await insertRegistration(
			t,
			eventId,
			firstWaiting._id,
			"waitlist",
			now + 1,
		);
		const secondWaiting = await insertUser(t, "andre-i-ko@example.com");
		const secondWaitingId = await insertRegistration(
			t,
			eventId,
			secondWaiting._id,
			"waitlist",
			now + 2,
		);

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, firstWaitingId)).toBe("pending");
		expect(await getRegistrationStatus(t, secondWaitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"forst-i-ko@example.com",
		]);
	});

	it("does not advance the waitlist when a waitlisted registrant leaves, even with seats free", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 10 });
		const leaving = await insertUser(t, "forlater@example.com");
		const leavingId = await insertRegistration(t, eventId, leaving._id, "waitlist", now);
		const stayingWaiting = await insertUser(t, "blir@example.com");
		const stayingWaitingId = await insertRegistration(
			t,
			eventId,
			stayingWaiting._id,
			"waitlist",
			now + 1,
		);

		await asUser(t, leaving).mutation(mutations.unregister, { id: leavingId });
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, stayingWaitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});

	it("leaves the waitlist untouched when the freed seat is still filled by others", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const leaving = await insertUser(t, "forlater@example.com");
		const leavingId = await insertRegistration(t, eventId, leaving._id, "registered", now);
		const alreadyOffered = await insertUser(t, "tilbudt@example.com");
		await insertRegistration(t, eventId, alreadyOffered._id, "pending", now + 1);
		const waiting = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waiting._id, "waitlist", now + 2);

		await asUser(t, leaving).mutation(mutations.unregister, { id: leavingId });
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});

	it("gives and emails the owner a point when they leave less than 24 hours before the start", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + HOUR_IN_MS });
		const owner = await insertUser(t, "eier@example.com");
		const studentId = await insertStudent(t, owner._id);
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		expect(await listPoints(t, studentId)).toMatchObject([{ severity: 1, registrationId }]);
		expect(await listDelayedPointEmails(t)).toEqual(["eier@example.com"]);
	});

	it("gives no point when the owner leaves more than 24 hours before the start", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + 2 * DAY_IN_MS });
		const owner = await insertUser(t, "eier@example.com");
		const studentId = await insertStudent(t, owner._id);
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		expect(await listPoints(t, studentId)).toHaveLength(0);
	});

	it("gives no point when an organizer removes someone late", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + HOUR_IN_MS });
		const attendee = await insertUser(t, "deltaker@example.com");
		const studentId = await insertStudent(t, attendee._id);
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);

		await asUser(t, organizer).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		expect(await listPoints(t, studentId)).toHaveLength(0);
	});

	it("gives no point when a waitlisted registrant leaves late", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + HOUR_IN_MS });
		const owner = await insertUser(t, "eier@example.com");
		const studentId = await insertStudent(t, owner._id);
		const registrationId = await insertRegistration(t, eventId, owner._id, "waitlist");

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		expect(await listPoints(t, studentId)).toHaveLength(0);
	});

	it("gives no point when the leaving owner is not a student", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + HOUR_IN_MS });
		const owner = await insertUser(t, "ikkestudent@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, registrationId)).toBeNull();
	});

	it("returns only the receipt, the ids and the status, never the note", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");

		await asUser(t, owner).mutation(mutations.updateNote, {
			id: registrationId,
			note: "Alvorlig nøtteallergi",
		});

		const result = await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });

		expect(result).toStrictEqual({
			deletionId: expect.any(String),
			undoUntil: expect.any(Number),
			registrationId,
			eventId,
			status: "registered",
		});
		expect(JSON.stringify(result)).not.toContain("nøtteallergi");
	});

	it("refuses a registration that no longer exists", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");
		await t.run((ctx) => ctx.db.delete(registrationId));

		const message = await getRefusalMessage(
			asUser(t, owner).mutation(mutations.unregister, { id: registrationId }),
		);

		expect(message).toContain("ble ikke funnet");
	});
});

describe("updateNote", () => {
	it("lets the owner set their own note", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");

		await asUser(t, owner).mutation(mutations.updateNote, {
			id: registrationId,
			note: "Vegetarianer",
		});

		expect((await loadRegistration(t, registrationId))?.note).toBe("Vegetarianer");
	});

	it("lets an organizer edit somebody else's note", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const attendee = await insertUser(t, "deltaker@example.com");
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);

		await asUser(t, organizer).mutation(mutations.updateNote, {
			id: registrationId,
			note: "Allergisk mot nøtter",
		});

		expect((await loadRegistration(t, registrationId))?.note).toBe("Allergisk mot nøtter");
	});

	it("refuses another student", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");
		const otherStudent = await insertUser(t, "annen@example.com");

		const message = await getRefusalMessage(
			asUser(t, otherStudent).mutation(mutations.updateNote, {
				id: registrationId,
				note: "Allergisk mot alt",
			}),
		);

		expect(message).toContain("annen bruker");
	});
});

describe("updateAttendance", () => {
	it("refuses a plain student", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const attendee = await insertUser(t, "deltaker@example.com");
		await insertStudent(t, attendee._id);
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const bystander = await insertUser(t, "tilskuer@example.com");

		const message = await getRefusalMessage(
			asUser(t, bystander).mutation(mutations.updateAttendance, {
				id: registrationId,
				newStatus: "confirmed",
			}),
		);

		expect(message).toContain("Bare arrangører eller administratorer");
	});

	it.each([
		{ newStatus: "confirmed" as const, expectedPoints: 0 },
		{ newStatus: "late" as const, expectedPoints: 1 },
		{ newStatus: "no_show" as const, expectedPoints: 2 },
	])("gives $expectedPoints points for $newStatus", async ({ newStatus, expectedPoints }) => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const attendee = await insertUser(t, "deltaker@example.com");
		const studentId = await insertStudent(t, attendee._id);
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);

		await asUser(t, organizer).mutation(mutations.updateAttendance, {
			id: registrationId,
			newStatus,
		});

		expect(await sumPoints(t, studentId)).toBe(expectedPoints);
		expect((await loadRegistration(t, registrationId))?.attendanceStatus).toBe(newStatus);
	});

	it("records attendance without points for a waitlisted registrant", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const waiting = await insertUser(t, "venter@example.com");
		const studentId = await insertStudent(t, waiting._id);
		const registrationId = await insertRegistration(t, eventId, waiting._id, "waitlist");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);

		await asUser(t, organizer).mutation(mutations.updateAttendance, {
			id: registrationId,
			newStatus: "no_show",
		});

		expect((await loadRegistration(t, registrationId))?.attendanceStatus).toBe("no_show");
		expect(await listPoints(t, studentId)).toHaveLength(0);
	});

	it("refuses a registered attendee who has no student record and records no attendance", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const attendee = await insertUser(t, "ikkestudent@example.com");
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);

		const message = await getRefusalMessage(
			asUser(t, organizer).mutation(mutations.updateAttendance, {
				id: registrationId,
				newStatus: "confirmed",
			}),
		);

		expect(message).toContain("ikke funnet");
		expect((await loadRegistration(t, registrationId))?.attendanceStatus).toBeUndefined();
	});

	it("emails the student about the points they were given", async () => {
		const { t, mark } = await createAttendanceScenario();

		await mark("late");

		expect(await listDelayedPointEmails(t)).toEqual(["deltaker@example.com"]);
	});

	it("holds the point and lockout emails until the delay has passed", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();
		await givePoints(t, studentId, 1);

		await mark("no_show");
		vi.advanceTimersByTime(DAY_IN_MS - 1);
		await t.finishInProgressScheduledFunctions();

		expect(await listScheduledRecipients(t, "sendGottenPointsEmail")).toEqual([]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([]);

		expect(await listDelayedPointEmails(t)).toEqual(["deltaker@example.com"]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([
			"deltaker@example.com",
		]);
	});

	it("sends no point or lockout email when the penalty is corrected within the delay", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();
		const sendEmail = vi.spyOn(trackedEmail, "sendEmail");
		await givePoints(t, studentId, 1);

		await mark("no_show");
		await mark("confirmed");

		expect(await listDelayedPointEmails(t)).toEqual([]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([]);
		expect(sendEmail).not.toHaveBeenCalled();
	});

	it("tells the student when a point they were emailed about is corrected away", async () => {
		const { t, mark } = await createAttendanceScenario();
		const sendEmail = vi.spyOn(trackedEmail, "sendEmail").mockResolvedValue("email-id" as never);

		await mark("no_show");
		vi.advanceTimersByTime(DAY_IN_MS + HOUR_IN_MS);
		await t.finishInProgressScheduledFunctions();
		await mark("confirmed");

		expect(sendEmail).toHaveBeenCalledOnce();
		expect(sendEmail.mock.calls[0]?.[1]).toMatchObject({
			from: "Navet <info@ifinavet.no>",
			replyTo: ["arrangor@example.com"],
			to: "deltaker@example.com",
			subject: "Prikken for Testarrangement er fjernet",
			text: expect.stringMatching(/^Halla Test, .*prikk for Testarrangement.*Test Testesen/s),
		});
	});

	it("keeps the attendance correction when the removed point email fails", async () => {
		const { t, studentId, registrationId, mark } = await createAttendanceScenario();
		vi.spyOn(trackedEmail, "sendEmail").mockRejectedValue(new Error("Resend unavailable"));
		vi.spyOn(console, "error").mockImplementation(() => {});

		await mark("no_show");
		vi.advanceTimersByTime(DAY_IN_MS + HOUR_IN_MS);
		await t.finishInProgressScheduledFunctions();
		await mark("confirmed");

		expect(await sumPoints(t, studentId)).toBe(0);
		expect((await loadRegistration(t, registrationId))?.attendanceStatus).toBe("confirmed");
	});

	it("sends no lockout email when an older point is removed within the delay", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();
		const olderPointId = await givePoints(t, studentId, 1);

		await mark("no_show");
		await t.run((ctx) => ctx.db.delete(olderPointId));

		expect(await listDelayedPointEmails(t)).toEqual(["deltaker@example.com"]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([]);
	});

	async function createAttendanceScenario() {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const attendee = await insertUser(t, "deltaker@example.com");
		const studentId = await insertStudent(t, attendee._id);
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);
		const mark = (newStatus: "confirmed" | "late" | "no_show") =>
			asUser(t, organizer).mutation(mutations.updateAttendance, { id: registrationId, newStatus });
		return { t, studentId, eventId, registrationId, mark };
	}

	async function insertLegacyNoShow(
		t: Awaited<ReturnType<typeof createAttendanceScenario>>["t"],
		{ studentId, eventId, registrationId }: Awaited<ReturnType<typeof createAttendanceScenario>>,
	) {
		await t.run(async (ctx) => {
			const event = await ctx.db.get(eventId);
			await ctx.db.patch(registrationId, { attendanceStatus: "no_show" });
			await ctx.db.insert("points", {
				studentId,
				severity: 2,
				reason: `Du fikk 2 prikker for å ikke møte til arrangementet "${event?.title}".`,
			});
			await ctx.db.insert("points", { studentId, reason: "Manuell prikk", severity: 1 });
		});
	}

	it("refunds a no-show penalty given before points were linked to registrations", async () => {
		const scenario = await createAttendanceScenario();
		await insertLegacyNoShow(scenario.t, scenario);

		await scenario.mark("confirmed");

		expect(await sumPoints(scenario.t, scenario.studentId)).toBe(1);
	});

	it("replaces an unlinked no-show penalty when corrected to late", async () => {
		const scenario = await createAttendanceScenario();
		await insertLegacyNoShow(scenario.t, scenario);

		await scenario.mark("late");

		expect(await sumPoints(scenario.t, scenario.studentId)).toBe(2);
	});

	it("does not recreate an expired penalty when the same status is set again", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();

		await mark("no_show");
		await t.run(async (ctx) => {
			const points = await ctx.db.query("points").collect();
			await Promise.all(points.map((point) => ctx.db.delete(point._id)));
		});
		await mark("no_show");

		expect(await sumPoints(t, studentId)).toBe(0);
		expect(await listDelayedPointEmails(t)).toEqual([]);
	});

	it("soft deletes the old point with the organizer and reason when the status changes", async () => {
		const { t, studentId, registrationId, mark } = await createAttendanceScenario();
		await mark("no_show");
		const [original] = await listPoints(t, studentId);

		await mark("late");

		expect(await listRemovedPoints(t, studentId)).toMatchObject([
			{
				_id: original?._id,
				registrationId,
				severity: 2,
				removalReason: "attendance_corrected",
				removedBy: expect.any(String),
				removedAt: expect.any(Number),
			},
		]);
		expect(await listPoints(t, studentId)).toMatchObject([{ severity: 1, registrationId }]);
	});

	it("marks an expired penalty as corrected without restoring it", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();
		await mark("no_show");
		const [original] = await listPoints(t, studentId);
		if (!original) throw new Error("no-show gave no point");
		const expiredAt = Date.now();
		await t.run((ctx) =>
			ctx.db.patch(original._id, { removedAt: expiredAt, removalReason: "expired" }),
		);

		await mark("confirmed");

		expect(await listRemovedPoints(t, studentId)).toMatchObject([
			{ _id: original._id, removalReason: "attendance_corrected", removedAt: expiredAt },
		]);
		expect(await sumPoints(t, studentId)).toBe(0);
	});

	it("does not count points removed by an earlier correction again", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();
		await mark("no_show");
		await mark("confirmed");
		await mark("no_show");
		await mark("confirmed");

		expect(await listRemovedPoints(t, studentId)).toHaveLength(2);
		expect(await sumPoints(t, studentId)).toBe(0);
	});

	it("refunds the points when a no-show is corrected to confirmed", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();

		await mark("no_show");
		await mark("confirmed");

		expect(await sumPoints(t, studentId)).toBe(0);
	});

	it("replaces the no-show points when corrected to late", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();

		await mark("no_show");
		await mark("late");

		expect(await sumPoints(t, studentId)).toBe(1);
	});

	it("does not stack points or emails when the same status is set twice", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();

		await mark("no_show");
		await mark("no_show");

		expect(await sumPoints(t, studentId)).toBe(2);
		expect(await listDelayedPointEmails(t)).toHaveLength(1);
	});

	it("keeps points given for other reasons when attendance is corrected", async () => {
		const { t, studentId, mark } = await createAttendanceScenario();
		await t.run((ctx) =>
			ctx.db.insert("points", { studentId, reason: "Manuell prikk", severity: 1 }),
		);

		await mark("no_show");
		await mark("confirmed");

		expect(await sumPoints(t, studentId)).toBe(1);
	});
});

describe("makeStatusPending via the waitlist promotion path", () => {
	it("promotes in registration-time order across repeated seat releases", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 2 });
		const firstSeated = await insertUser(t, "sitter-1@example.com");
		const firstSeatedId = await insertRegistration(t, eventId, firstSeated._id, "registered", now);
		const secondSeated = await insertUser(t, "sitter-2@example.com");
		const secondSeatedId = await insertRegistration(
			t,
			eventId,
			secondSeated._id,
			"registered",
			now + 1,
		);
		const earlyWaiting = await insertUser(t, "tidlig-venter@example.com");
		await insertRegistration(t, eventId, earlyWaiting._id, "waitlist", now + 2);
		const lateWaiting = await insertUser(t, "sen-venter@example.com");
		await insertRegistration(t, eventId, lateWaiting._id, "waitlist", now + 3);

		await asUser(t, firstSeated).mutation(mutations.unregister, { id: firstSeatedId });
		await asUser(t, secondSeated).mutation(mutations.unregister, { id: secondSeatedId });
		await endUndoWindow(t);

		expect(await listStatusEmails(t, eventId, "pending")).toEqual([
			"sen-venter@example.com",
			"tidlig-venter@example.com",
		]);
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"tidlig-venter@example.com",
			"sen-venter@example.com",
		]);
	});
});

describe("engagement logging", () => {
	it("logs a registered change when a seat is taken directly", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const student = await insertUser(t, "logg-student@example.com");

		await asUser(t, student).mutation(mutations.register, { eventId });

		const log = await listRegistrationLog(t, eventId);
		expect(log).toHaveLength(1);
		expect(log[0]).toMatchObject({ userId: student._id, change: "registered" });
	});

	it("logs a waitlisted change when the event is full", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const seated = await insertUser(t, "logg-sitter@example.com");
		await insertRegistration(t, eventId, seated._id, "registered");
		const latecomer = await insertUser(t, "logg-sen@example.com");

		await asUser(t, latecomer).mutation(mutations.register, { eventId });

		const log = await listRegistrationLog(t, eventId);
		expect(log).toEqual([expect.objectContaining({ userId: latecomer._id, change: "waitlisted" })]);
	});

	it("logs an accepted change when a pending offer is confirmed", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "logg-eier@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "pending");

		await asUser(t, owner).mutation(mutations.acceptPendingRegistration, { id: registrationId });

		const log = await listRegistrationLog(t, eventId);
		expect(log).toEqual([
			expect.objectContaining({ userId: owner._id, change: "accepted", fromStatus: "pending" }),
		]);
	});

	it("logs an unregistered change with the previous status", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const owner = await insertUser(t, "logg-forlater@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered");

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });

		const log = await listRegistrationLog(t, eventId);
		expect(log).toEqual([
			expect.objectContaining({
				userId: owner._id,
				change: "unregistered",
				fromStatus: "registered",
			}),
		]);
	});

	it("logs an offered change when a freed seat is offered to the next in line", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const owner = await insertUser(t, "logg-eier2@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered", now);
		const waiting = await insertUser(t, "logg-venter@example.com");
		await insertRegistration(t, eventId, waiting._id, "waitlist", now + 1);

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		const log = await listRegistrationLog(t, eventId);
		expect(log).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					userId: waiting._id,
					change: "offered",
					fromStatus: "waitlist",
				}),
			]),
		);
	});

	it("logs a cleared change when a waitlisted registrant's user no longer exists", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const owner = await insertUser(t, "logg-eier3@example.com");
		const registrationId = await insertRegistration(t, eventId, owner._id, "registered", now);
		const ghost = await insertUser(t, "logg-spokelse@example.com");
		await insertRegistration(t, eventId, ghost._id, "waitlist", now + 1);
		await t.run((ctx) => ctx.db.delete(ghost._id));

		await asUser(t, owner).mutation(mutations.unregister, { id: registrationId });
		await endUndoWindow(t);

		const log = await listRegistrationLog(t, eventId);
		expect(log).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ userId: ghost._id, change: "cleared", fromStatus: "waitlist" }),
			]),
		);
	});
});

describe("attendance history", () => {
	async function listAttendanceLog(t: TestBackend, registrationId: Id<"registrations">) {
		return t.run((ctx) =>
			ctx.db
				.query("attendanceLog")
				.withIndex("by_registrationId_and_at", (q) => q.eq("registrationId", registrationId))
				.collect(),
		);
	}

	async function arrange() {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId);
		const attendee = await insertUser(t, "deltaker@example.com");
		await insertStudent(t, attendee._id);
		const registrationId = await insertRegistration(t, eventId, attendee._id, "registered");
		const organizer = await insertUser(t, "arrangor@example.com");
		await insertOrganizer(t, eventId, organizer._id);
		return { t, eventId, attendee, registrationId, organizer };
	}

	it("records the first mark without an old status and names who marked it", async () => {
		const { t, eventId, attendee, registrationId, organizer } = await arrange();

		await asUser(t, organizer).mutation(mutations.updateAttendance, {
			id: registrationId,
			newStatus: "late",
		});

		const [entry, ...rest] = await listAttendanceLog(t, registrationId);
		expect(rest).toHaveLength(0);
		expect(entry).toMatchObject({
			eventId,
			registrationId,
			userId: attendee._id,
			toStatus: "late",
			markedBy: organizer._id,
		});
		expect(entry).not.toHaveProperty("fromStatus");
		expect(entry?.at).toBeGreaterThan(0);
	});

	it("records a correction with the old status", async () => {
		const { t, registrationId, organizer } = await arrange();
		const call = asUser(t, organizer);

		await call.mutation(mutations.updateAttendance, { id: registrationId, newStatus: "no_show" });
		await call.mutation(mutations.updateAttendance, { id: registrationId, newStatus: "confirmed" });

		const entries = await listAttendanceLog(t, registrationId);
		expect(entries.map(({ fromStatus, toStatus }) => [fromStatus, toStatus])).toEqual([
			[undefined, "no_show"],
			["no_show", "confirmed"],
		]);
	});

	it("records nothing when the same status is marked again", async () => {
		const { t, registrationId, organizer } = await arrange();
		const call = asUser(t, organizer);

		await call.mutation(mutations.updateAttendance, { id: registrationId, newStatus: "confirmed" });
		await call.mutation(mutations.updateAttendance, { id: registrationId, newStatus: "confirmed" });

		expect(await listAttendanceLog(t, registrationId)).toHaveLength(1);
	});

	it("records nothing when a plain student is refused", async () => {
		const { t, registrationId } = await arrange();
		const bystander = await insertUser(t, "tilskuer@example.com");

		await getRefusalMessage(
			asUser(t, bystander).mutation(mutations.updateAttendance, {
				id: registrationId,
				newStatus: "confirmed",
			}),
		);

		expect(await listAttendanceLog(t, registrationId)).toHaveLength(0);
	});
});
