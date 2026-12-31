import { DAY_MS } from "@workspace/shared/time";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	insertEvent,
	insertMember,
	insertRegistration,
	insertStudent,
	insertUser,
	requireValue,
	setup,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const parseTimestamp = (iso: string) => Date.parse(iso);

async function createInternalClient() {
	const { t, companyId } = await setup();
	const intern = await insertMember(t, "internal", "intern@example.com");
	return { t, companyId, intern: asUser(t, intern) };
}

async function registerStudent(
	t: Awaited<ReturnType<typeof setup>>["t"],
	email: string,
	eventId: Id<"events">,
	year: number,
	time: number,
) {
	const user = await insertUser(t, email);
	await insertStudent(t, user._id, { year });
	await insertRegistration(t, eventId, user._id, "registered", time);
	return user;
}

afterEach(() => {
	vi.useRealTimers();
});

describe("paceCurve", () => {
	it("drops the projection once registration has closed", async () => {
		const { t, companyId, intern } = await createInternalClient();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: parseTimestamp("2026-10-01T10:00:00Z"),
			eventStart: parseTimestamp("2026-10-10T16:00:00Z"),
		});
		await registerStudent(t, "ada@example.com", eventId, 2, parseTimestamp("2026-10-02T10:00:00Z"));

		const curve = await intern.query(api.engagement.queries.paceCurve, {
			eventId,
			now: parseTimestamp("2026-10-20T10:00:00Z"),
		});

		expect(curve?.progress).toBe(1);
		expect(curve?.registered).toBe(1);
		expect(curve?.projected).toBeNull();
		expect(curve?.points.every(({ projected }) => projected === null)).toBe(true);
	});

	it("does not extrapolate a final count without comparable history", async () => {
		const { t, companyId, intern } = await createInternalClient();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: parseTimestamp("2026-10-01T10:00:00Z"),
			eventStart: parseTimestamp("2026-10-11T10:00:00Z"),
		});
		await registerStudent(t, "ada@example.com", eventId, 2, parseTimestamp("2026-10-02T10:00:00Z"));

		const curve = await intern.query(api.engagement.queries.paceCurve, {
			eventId,
			now: parseTimestamp("2026-10-06T10:00:00Z"),
		});

		expect(curve?.progress).toBe(0.5);
		expect(curve?.projected).toBeNull();
	});

	it("shows no projection before anyone has registered", async () => {
		const { t, companyId, intern } = await createInternalClient();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: parseTimestamp("2026-10-01T10:00:00Z"),
			eventStart: parseTimestamp("2026-10-11T10:00:00Z"),
		});

		const curve = await intern.query(api.engagement.queries.paceCurve, {
			eventId,
			now: parseTimestamp("2026-10-06T10:00:00Z"),
		});

		expect(curve?.projected).toBeNull();
	});
});

describe("historical forecast scenarios", () => {
	it("uses legacy history without a reminder setting for events with reminders enabled", async () => {
		vi.stubEnv("APP_ENV", "local");
		vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3218");
		const { t, intern } = await createInternalClient();
		const image = await t.run((ctx) => ctx.storage.store(new Blob(["logo"])));
		const seeded = await t.mutation(internal.engagement.forecastSeed.insert, { image });
		const eventId = seeded.eventIds?.[1];
		if (!eventId) throw new Error("Expected preview fixtures");
		const now = Date.now();
		await t.run(async (ctx) => {
			const events = await ctx.db.query("events").take(100);
			await Promise.all(
				events
					.filter((event) => event.eventStart < now)
					.map((event) => ctx.db.patch(event._id, { remindersEnabled: undefined })),
			);
		});
		const curve = await intern.query(api.engagement.queries.paceCurve, { eventId, now });
		expect(curve?.baselineSize).toBe(6);
		expect(curve?.projected).toBe(5);
		vi.unstubAllEnvs();
	});

	it("predicts both recovery and a continued decline, with no optimistic fallback", async () => {
		vi.stubEnv("APP_ENV", "local");
		vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3218");
		const { t, intern } = await createInternalClient();
		const image = await t.run((ctx) => ctx.storage.store(new Blob(["logo"])));
		const seeded = await t.mutation(internal.engagement.forecastSeed.insert, { image });
		if (!seeded.eventIds) throw new Error("Expected preview fixtures");
		const now = Date.now();
		const [good, bad, sparse] = await Promise.all(
			seeded.eventIds.map((eventId) =>
				intern.query(api.engagement.queries.paceCurve, { eventId, now }),
			),
		);
		expect(good?.baselineSize).toBe(6);
		expect(bad?.baselineSize).toBe(6);
		for (const curve of [good, bad]) {
			const future = requireValue(curve)
				.points.filter((p) => p.projected !== null)
				.map((p) => requireValue(p.projected));
			expect(future.length).toBeGreaterThan(3);
			expect(future[0]).toBe(requireValue(curve).registered);
			const lowest = Math.min(...future);
			expect(lowest).toBeLessThan(requireValue(curve).registered);
			if (curve === good) expect(future.at(-1)).toBeGreaterThan(lowest);
			else expect(future.at(-1)).toBe(lowest);
			expect(future.at(-1)).toBe(requireValue(curve).projected);
		}
		expect(requireValue(good).projected).toBeGreaterThan(requireValue(requireValue(bad).projected));
		expect(requireValue(bad).projected).toBeLessThan(requireValue(bad).registered);
		expect(sparse?.projected).toBeNull();
		expect(sparse?.reminders).toEqual([]);
		expect(good?.reminders.map((r) => r.status)).toEqual(["Satt i kø", "Planlagt"]);
		const user = await t.run((ctx) => ctx.db.query("users").first());
		const event = await t.run((ctx) => ctx.db.get(requireValue(requireValue(seeded.eventIds)[0])));
		await t.run((ctx) =>
			ctx.db.insert("eventReminderDeliveries", {
				eventId: requireValue(requireValue(seeded.eventIds)[0]),
				eventStart: requireValue(event).eventStart,
				kind: "week",
				userId: requireValue(user)._id,
				emailId: "preview-sent",
				sent: true,
				sentAt: now - DAY_MS,
			}),
		);
		const sentCurve = await intern.query(api.engagement.queries.paceCurve, {
			eventId: requireValue(seeded.eventIds[0]),
			now,
		});
		expect(sentCurve?.reminders[0]?.status).toBe("Utsending startet");
		expect(sentCurve?.reminders[0]?.at).toBe(now - DAY_MS);
		vi.unstubAllEnvs();
	});
});

describe("unregisterLog", () => {
	it("shows who left in the latest wave and where they went", async () => {
		const { t, companyId, intern } = await createInternalClient();
		const eventStart = parseTimestamp("2026-10-11T10:00:00Z");
		const eventId = await insertEvent(t, companyId, { eventStart });
		const otherId = await insertEvent(t, companyId, { eventStart, title: "Kveldskurs" });
		const ada = await insertUser(t, "ada@example.com");
		await insertStudent(t, ada._id, { year: 2, studyProgram: "Informatikk: design" });
		const guest = await insertUser(t, "guest@example.com");
		const left = parseTimestamp("2026-10-05T10:00:00Z");
		await t.run(async (ctx) => {
			const log = (
				userId: Id<"users">,
				change: "unregistered" | "registered",
				time: number,
				event = eventId,
			) => ctx.db.insert("registrationLog", { eventId: event, userId, change, at: time });
			await log(guest._id, "unregistered", left - DAY_MS);
			await log(guest._id, "unregistered", left - 1000);
			await log(ada._id, "unregistered", left);
			await log(ada._id, "registered", left + 1000, otherId);
		});

		const movedTo = { eventId: otherId, title: "Kveldskurs" };
		expect(await intern.query(api.engagement.queries.unregisterLog, { eventId })).toMatchObject({
			entries: [
				{ at: left, studyProgram: "Informatikk: design", year: 2, movedTo },
				{ at: left - 1000, studyProgram: null, year: null, movedTo: null },
			],
			topDestination: { title: "Kveldskurs", count: 1 },
		});
	});
});
