import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	DAY_IN_MS,
	type EventOverrides,
	emailsWithStatus,
	getRegistrationStatus,
	HOUR_IN_MS,
	insertEvent,
	insertRegistration,
	insertUser,
	listScheduledRecipients,
	registrationLogFor,
	setup,
} from "../../../test/fixtures";
import { internal } from "../../_generated/api";

const waitlistMutations = internal.events.waitlist.mutations;

const ANSWER_TIME_LIMIT_IN_MS = 24 * HOUR_IN_MS;
const EXPIRED_OFFER_AGE_IN_MS = ANSWER_TIME_LIMIT_IN_MS + HOUR_IN_MS;

const SKIPPED_EVENTS: {
	reason: string;
	overridesAt: (now: number) => EventOverrides;
}[] = [
	{ reason: "is unpublished", overridesAt: () => ({ published: false }) },
	{
		reason: "registers through an external url",
		overridesAt: () => ({
			externalEvent: true,
			externalUrl: "https://example.com/pamelding",
		}),
	},
	{
		reason: "started more than an hour ago",
		overridesAt: (now) => ({ eventStart: now - 2 * HOUR_IN_MS }),
	},
	{
		reason: "has not opened registration yet",
		overridesAt: (now) => ({ registrationOpens: now + DAY_IN_MS }),
	},
	{
		reason: "opened registration more than a month ago",
		overridesAt: (now) => ({ registrationOpens: now - 40 * DAY_IN_MS }),
	},
];

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date().setHours(12, 0, 0, 0) });
});

afterEach(() => {
	vi.useRealTimers();
});

describe("checkPendingRegistrations", () => {
	it("moves an expired offer to the back and offers the seat to the next in line", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const expiredUser = await insertUser(t, "utlopt@example.com");
		const expiredId = await insertRegistration(
			t,
			eventId,
			expiredUser._id,
			"pending",
			now - EXPIRED_OFFER_AGE_IN_MS,
		);
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(
			t,
			eventId,
			waitingUser._id,
			"waitlist",
			now - 10 * HOUR_IN_MS,
		);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
		expect(await getRegistrationStatus(t, expiredId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"venter@example.com",
		]);
	});

	it("re-offers the seat to the same person when nobody else is waiting", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const expiredUser = await insertUser(t, "eneste@example.com");
		const expiredId = await insertRegistration(
			t,
			eventId,
			expiredUser._id,
			"pending",
			now - EXPIRED_OFFER_AGE_IN_MS,
		);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, expiredId)).toBe("pending");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"eneste@example.com",
		]);
	});

	it("leaves an offer that is still inside the answer window alone", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const offeredUser = await insertUser(t, "tilbudt@example.com");
		const offeredId = await insertRegistration(
			t,
			eventId,
			offeredUser._id,
			"pending",
			now - 20 * HOUR_IN_MS,
		);
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, offeredId)).toBe("pending");
		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});

	it.each(SKIPPED_EVENTS)(
		"leaves an expired offer alone when the event $reason",
		async ({ overridesAt }) => {
			const { t, companyId } = await setup();
			const now = Date.now();
			const eventId = await insertEvent(t, companyId, overridesAt(now));
			const expiredUser = await insertUser(t, "utlopt@example.com");
			const expiredId = await insertRegistration(
				t,
				eventId,
				expiredUser._id,
				"pending",
				now - EXPIRED_OFFER_AGE_IN_MS,
			);

			await t.mutation(waitlistMutations.checkPendingRegistrations, {});

			expect(await getRegistrationStatus(t, expiredId)).toBe("pending");
		},
	);

	it("offers every seat freed by offers expiring in the same run", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 3 });
		const seatedUser = await insertUser(t, "sitter@example.com");
		await insertRegistration(t, eventId, seatedUser._id, "registered", now);
		const firstExpired = await insertUser(t, "utlopt-1@example.com");
		const firstExpiredId = await insertRegistration(
			t,
			eventId,
			firstExpired._id,
			"pending",
			now - EXPIRED_OFFER_AGE_IN_MS - 1,
		);
		const secondExpired = await insertUser(t, "utlopt-2@example.com");
		const secondExpiredId = await insertRegistration(
			t,
			eventId,
			secondExpired._id,
			"pending",
			now - EXPIRED_OFFER_AGE_IN_MS,
		);
		const firstWaiting = await insertUser(t, "venter-1@example.com");
		await insertRegistration(t, eventId, firstWaiting._id, "waitlist", now - 10 * HOUR_IN_MS);
		const secondWaiting = await insertUser(t, "venter-2@example.com");
		await insertRegistration(t, eventId, secondWaiting._id, "waitlist", now - 9 * HOUR_IN_MS);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await emailsWithStatus(t, eventId, "pending")).toEqual([
			"venter-1@example.com",
			"venter-2@example.com",
		]);
		expect(await getRegistrationStatus(t, firstExpiredId)).toBe("waitlist");
		expect(await getRegistrationStatus(t, secondExpiredId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"venter-1@example.com",
			"venter-2@example.com",
		]);
	});

	it("skips past a waitlisted registration whose user is gone", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const expiredUser = await insertUser(t, "utlopt@example.com");
		await insertRegistration(t, eventId, expiredUser._id, "pending", now - EXPIRED_OFFER_AGE_IN_MS);
		const departedUser = await insertUser(t, "slettet@example.com");
		const departedId = await insertRegistration(
			t,
			eventId,
			departedUser._id,
			"waitlist",
			now - 10 * HOUR_IN_MS,
		);
		await t.run((ctx) => ctx.db.delete(departedUser._id));
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(
			t,
			eventId,
			waitingUser._id,
			"waitlist",
			now - 9 * HOUR_IN_MS,
		);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, departedId)).toBeNull();
		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"venter@example.com",
		]);
	});

	it("offers no seat once the event has started", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1, eventStart: now });
		const expiredUser = await insertUser(t, "utlopt@example.com");
		await insertRegistration(t, eventId, expiredUser._id, "pending", now - EXPIRED_OFFER_AGE_IN_MS);
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});

	it("does not offer a seat past the participation limit", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const seatedUser = await insertUser(t, "sitter@example.com");
		await insertRegistration(t, eventId, seatedUser._id, "registered", now);
		const expiredUser = await insertUser(t, "utlopt@example.com");
		const expiredId = await insertRegistration(
			t,
			eventId,
			expiredUser._id,
			"pending",
			now - EXPIRED_OFFER_AGE_IN_MS,
		);
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(
			t,
			eventId,
			waitingUser._id,
			"waitlist",
			now - 10 * HOUR_IN_MS,
		);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, expiredId)).toBe("waitlist");
		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});
});

describe("clearWaitlistAndPending", () => {
	it("clears everyone who is not seated and tells them the seats are free for all", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 10,
			eventStart: now + HOUR_IN_MS,
		});
		const seatedUser = await insertUser(t, "sitter@example.com");
		const seatedId = await insertRegistration(t, eventId, seatedUser._id, "registered", now);
		const offeredUser = await insertUser(t, "tilbudt@example.com");
		const offeredId = await insertRegistration(t, eventId, offeredUser._id, "pending", now + 1);
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now + 2);

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		expect(await getRegistrationStatus(t, seatedId)).toBe("registered");
		expect(await getRegistrationStatus(t, offeredId)).toBeNull();
		expect(await getRegistrationStatus(t, waitingId)).toBeNull();
		expect((await listScheduledRecipients(t, "sendFreeForAll")).sort()).toEqual([
			"tilbudt@example.com",
			"venter@example.com",
		]);
	});

	it("announces no free seats for an event that started earlier the same day", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { eventStart: now - HOUR_IN_MS });
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now);

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendFreeForAll")).toEqual([]);
	});

	it("keeps the waitlist when the event is already full", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 1,
			eventStart: now + HOUR_IN_MS,
		});
		const seatedUser = await insertUser(t, "sitter@example.com");
		await insertRegistration(t, eventId, seatedUser._id, "registered", now);
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now + 1);

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendFreeForAll")).toEqual([]);
	});

	it("keeps the waitlist when more people have a seat than the event allows", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 1,
			eventStart: now + HOUR_IN_MS,
		});
		for (const email of ["en@example.com", "to@example.com"]) {
			const seated = await insertUser(t, email);
			await insertRegistration(t, eventId, seated._id, "registered", now);
		}
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now + 1);

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendFreeForAll")).toEqual([]);
	});

	it("leaves an event on another day alone", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 10,
			eventStart: now + DAY_IN_MS,
		});
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now);

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendFreeForAll")).toEqual([]);
	});

	it("drops a registration whose user is gone without emailing anyone", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 10,
			eventStart: now + HOUR_IN_MS,
		});
		const departedUser = await insertUser(t, "slettet@example.com");
		const departedId = await insertRegistration(t, eventId, departedUser._id, "waitlist", now);
		await t.run((ctx) => ctx.db.delete(departedUser._id));

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		expect(await getRegistrationStatus(t, departedId)).toBeNull();
		expect(await listScheduledRecipients(t, "sendFreeForAll")).toEqual([]);
	});

	it("clears an unpublished event too", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 10,
			eventStart: now + HOUR_IN_MS,
			published: false,
		});
		const waitingUser = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now);

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		expect(await getRegistrationStatus(t, waitingId)).toBeNull();
	});
});

describe("engagement logging", () => {
	it("logs an expired change when checkPendingRegistrations moves an offer back", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const expiredUser = await insertUser(t, "logg-utlopt@example.com");
		await insertRegistration(t, eventId, expiredUser._id, "pending", now - EXPIRED_OFFER_AGE_IN_MS);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		const log = await registrationLogFor(t, eventId);
		expect(log).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					userId: expiredUser._id,
					change: "expired",
					fromStatus: "pending",
				}),
			]),
		);
	});

	it("logs a cleared change for a waitlisted registrant whose user no longer exists", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 10,
			eventStart: now + HOUR_IN_MS,
		});
		const departedUser = await insertUser(t, "logg-slettet@example.com");
		await insertRegistration(t, eventId, departedUser._id, "waitlist", now);
		await t.run((ctx) => ctx.db.delete(departedUser._id));

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		const log = await registrationLogFor(t, eventId);
		expect(log).toEqual([
			expect.objectContaining({
				userId: departedUser._id,
				change: "cleared",
				fromStatus: "waitlist",
			}),
		]);
	});

	it("logs a cleared change for every waitlisted and pending registration removed", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 10,
			eventStart: now + HOUR_IN_MS,
		});
		const offeredUser = await insertUser(t, "logg-tilbudt@example.com");
		await insertRegistration(t, eventId, offeredUser._id, "pending", now + 1);
		const waitingUser = await insertUser(t, "logg-venter@example.com");
		await insertRegistration(t, eventId, waitingUser._id, "waitlist", now + 2);

		await t.mutation(waitlistMutations.clearWaitlistAndPending, {});

		const log = await registrationLogFor(t, eventId);
		expect(log).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					userId: offeredUser._id,
					change: "cleared",
					fromStatus: "pending",
				}),
				expect.objectContaining({
					userId: waitingUser._id,
					change: "cleared",
					fromStatus: "waitlist",
				}),
			]),
		);
		expect(log).toHaveLength(2);
	});
});
