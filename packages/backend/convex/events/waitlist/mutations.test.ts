import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	DAY_IN_MS,
	type EventOverrides,
	getRegistrationStatus,
	HOUR_IN_MS,
	insertAccount,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertUser,
	listRegistrationLog,
	listScheduledRecipients,
	listStatusEmails,
	present,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"], now: new Date().setHours(12, 0, 0, 0) });
});

afterEach(() => vi.useRealTimers());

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
		reason: "has started",
		overridesAt: (now) => ({ eventStart: now - 1 }),
	},
	{
		reason: "has not opened registration yet",
		overridesAt: (now) => ({ registrationOpens: now + DAY_IN_MS }),
	},
];

const EXPIRING_EVENTS: typeof SKIPPED_EVENTS = [
	{ reason: "has no external url field", overridesAt: () => ({ externalUrl: undefined }) },
	{
		reason: "opened registration 40 days ago",
		overridesAt: (now) => ({ registrationOpens: now - 40 * DAY_IN_MS }),
	},
	{
		reason: "opened registration a year ago and starts in half a year",
		overridesAt: (now) => ({
			registrationOpens: now - 365 * DAY_IN_MS,
			eventStart: now + 180 * DAY_IN_MS,
		}),
	},
	{
		reason: "starts in a minute",
		overridesAt: (now) => ({ eventStart: now + 60_000 }),
	},
];

async function insertExpiredQueue(t: TestBackend, eventId: Id<"events">, now: number) {
	const expired = await insertUser(t, "utlopt@example.com");
	const waiting = await insertUser(t, "venter@example.com");
	const [expiredId, waitingId] = await Promise.all([
		insertRegistration(t, eventId, expired._id, "pending", now - EXPIRED_OFFER_AGE_IN_MS),
		insertRegistration(t, eventId, waiting._id, "waitlist", now - 10 * HOUR_IN_MS),
	]);
	return { expiredId, waitingId };
}

describe("checkPendingRegistrations", () => {
	it("moves an expired offer to the back and offers the seat to the next in line", async () => {
		const { t, companyId } = await setup();
		const now = Date.now();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const { expiredId, waitingId } = await insertExpiredQueue(t, eventId, now);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
		expect(await getRegistrationStatus(t, expiredId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"venter@example.com",
		]);
	});

	it("offers the seat to an organizer's workspace address", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		await insertExpiredQueue(t, eventId, Date.now());
		const waiting = await t.run((ctx) =>
			ctx.db
				.query("users")
				.withIndex("by_email", (q) => q.eq("email", "venter@example.com"))
				.unique(),
		);
		const { _id: userId } = present(waiting);
		await insertAccount(t, userId, "venter@ifinavet.no");
		await insertOrganizer(t, eventId, userId, "medhjelper");

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([
			"venter@ifinavet.no",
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

	it.each(EXPIRING_EVENTS)(
		"passes an expired offer on when the event $reason",
		async ({ overridesAt }) => {
			const { t, companyId } = await setup();
			const now = Date.now();
			const eventId = await insertEvent(t, companyId, {
				participationLimit: 1,
				...overridesAt(now),
			});
			const { expiredId, waitingId } = await insertExpiredQueue(t, eventId, now);

			await t.mutation(waitlistMutations.checkPendingRegistrations, {});

			expect(await getRegistrationStatus(t, expiredId)).toBe("waitlist");
			expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
		},
	);

	it("reaches an expired offer behind 200 other open events", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		const now = Date.now();
		await Promise.all(Array.from({ length: 200 }, () => insertEvent(t, companyId)));
		const eventId = await insertEvent(t, companyId, {
			participationLimit: 1,
			eventStart: now + 30 * DAY_IN_MS,
		});
		const { expiredId, waitingId } = await insertExpiredQueue(t, eventId, now);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await getRegistrationStatus(t, expiredId)).toBe("waitlist");
		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
	});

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

		expect(await listStatusEmails(t, eventId, "pending")).toEqual([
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
		const { waitingId } = await insertExpiredQueue(t, eventId, now);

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
		const { expiredId, waitingId } = await insertExpiredQueue(t, eventId, now);

		await t.mutation(waitlistMutations.checkPendingRegistrations, {});

		expect(await getRegistrationStatus(t, expiredId)).toBe("waitlist");
		expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
		expect(await listScheduledRecipients(t, "sendAvailableSeatEmail")).toEqual([]);
	});
});

describe("clearUnseatedRegistrations", () => {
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

		await t.mutation(waitlistMutations.clearUnseatedRegistrations, {});

		expect(await getRegistrationStatus(t, seatedId)).toBe("registered");
		expect(await getRegistrationStatus(t, offeredId)).toBeNull();
		expect(await getRegistrationStatus(t, waitingId)).toBeNull();
		expect((await listScheduledRecipients(t, "sendOpenSeatEmail")).sort()).toEqual([
			"tilbudt@example.com",
			"venter@example.com",
		]);
	});

	it("tells an organizer with two accounts once, at the workspace address", async () => {
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() + HOUR_IN_MS });
		const organizer = await insertUser(t, "organizer@uio.example");
		const workspaceLogin = await insertUser(t, "organizer@ifinavet.no");
		await insertAccount(t, organizer._id, "organizer@ifinavet.no");
		await insertOrganizer(t, eventId, organizer._id);
		const waitingIds = await Promise.all(
			[organizer, workspaceLogin].map(({ _id }) => insertRegistration(t, eventId, _id, "waitlist")),
		);

		await t.mutation(waitlistMutations.clearUnseatedRegistrations, {});

		expect(await listScheduledRecipients(t, "sendOpenSeatEmail")).toEqual([
			"organizer@ifinavet.no",
		]);
		for (const id of waitingIds) expect(await getRegistrationStatus(t, id)).toBeNull();
	});

	it.each([
		{ when: "the event started earlier the same day", startOffset: -HOUR_IN_MS, seated: 0 },
		{ when: "the event starts at that moment", startOffset: 0, seated: 0 },
		{ when: "the event is already full", startOffset: HOUR_IN_MS, seated: 1 },
		{ when: "more people have a seat than the event allows", startOffset: HOUR_IN_MS, seated: 2 },
		{ when: "the event is on another day", startOffset: DAY_IN_MS, seated: 0 },
	])(
		"keeps the waitlist and emails nobody when $when",
		async ({ startOffset: startsIn, seated }) => {
			const { t, companyId } = await setup();
			const now = Date.now();
			const eventId = await insertEvent(t, companyId, {
				participationLimit: 1,
				eventStart: now + startsIn,
			});
			for (let seat = 0; seat < seated; seat++) {
				const user = await insertUser(t, `sitter${seat}@example.com`);
				await insertRegistration(t, eventId, user._id, "registered", now);
			}
			const waitingUser = await insertUser(t, "venter@example.com");
			const waitingId = await insertRegistration(t, eventId, waitingUser._id, "waitlist", now + 1);

			await t.mutation(waitlistMutations.clearUnseatedRegistrations, {});

			expect(await getRegistrationStatus(t, waitingId)).toBe("waitlist");
			expect(await listScheduledRecipients(t, "sendOpenSeatEmail")).toEqual([]);
		},
	);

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

		await t.mutation(waitlistMutations.clearUnseatedRegistrations, {});

		expect(await getRegistrationStatus(t, departedId)).toBeNull();
		expect(await listScheduledRecipients(t, "sendOpenSeatEmail")).toEqual([]);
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

		await t.mutation(waitlistMutations.clearUnseatedRegistrations, {});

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

		const log = await listRegistrationLog(t, eventId);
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

		await t.mutation(waitlistMutations.clearUnseatedRegistrations, {});

		const log = await listRegistrationLog(t, eventId);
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

		await t.mutation(waitlistMutations.clearUnseatedRegistrations, {});

		const log = await listRegistrationLog(t, eventId);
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
