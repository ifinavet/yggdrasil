import { afterEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	grantRole,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertStudent,
	insertUser,
	present,
	setup,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

const at = (iso: string) => Date.parse(iso);

async function internTester() {
	const { t, companyId } = await setup();
	const intern = await insertUser(t, "intern@example.com");
	await grantRole(t, intern._id, "internal");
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

function startLogAt(time: number) {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(time);
}

async function firstLogCreation(t: Awaited<ReturnType<typeof setup>>["t"]) {
	return await t.run(async (ctx) => (await ctx.db.query("registrationLog").first())?._creationTime);
}

afterEach(() => {
	vi.useRealTimers();
});

describe("paceCurve", () => {
	it("drops the projection once registration has closed", async () => {
		const { t, companyId, intern } = await internTester();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: at("2026-10-01T10:00:00Z"),
			eventStart: at("2026-10-10T16:00:00Z"),
		});
		await registerStudent(t, "ada@example.com", eventId, 2, at("2026-10-02T10:00:00Z"));

		const curve = await intern.query(api.engagement.queries.paceCurve, {
			eventId,
			now: at("2026-10-20T10:00:00Z"),
		});

		expect(curve?.progress).toBe(1);
		expect(curve?.registered).toBe(1);
		expect(curve?.projected).toBeNull();
		expect(curve?.points.every(({ projected }) => projected === null)).toBe(true);
	});

	it("does not extrapolate a final count without comparable history", async () => {
		const { t, companyId, intern } = await internTester();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: at("2026-10-01T10:00:00Z"),
			eventStart: at("2026-10-11T10:00:00Z"),
		});
		await registerStudent(t, "ada@example.com", eventId, 2, at("2026-10-02T10:00:00Z"));

		const curve = await intern.query(api.engagement.queries.paceCurve, {
			eventId,
			now: at("2026-10-06T10:00:00Z"),
		});

		expect(curve?.progress).toBe(0.5);
		expect(curve?.projected).toBeNull();
	});

	it("shows no projection before anyone has registered", async () => {
		const { t, companyId, intern } = await internTester();
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: at("2026-10-01T10:00:00Z"),
			eventStart: at("2026-10-11T10:00:00Z"),
		});

		const curve = await intern.query(api.engagement.queries.paceCurve, {
			eventId,
			now: at("2026-10-06T10:00:00Z"),
		});

		expect(curve?.projected).toBeNull();
	});
});

describe("historical forecast scenarios", () => {
	it("uses legacy history without a reminder setting for events with reminders enabled", async () => {
		vi.stubEnv("APP_ENV", "local");
		vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3218");
		const { t, intern } = await internTester();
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
		const { t, intern } = await internTester();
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
			const future = present(curve)
				.points.filter((p) => p.projected !== null)
				.map((p) => present(p.projected));
			expect(future.length).toBeGreaterThan(3);
			expect(future[0]).toBe(present(curve).registered);
			const lowest = Math.min(...future);
			expect(lowest).toBeLessThan(present(curve).registered);
			if (curve === good) expect(future.at(-1)).toBeGreaterThan(lowest);
			else expect(future.at(-1)).toBe(lowest);
			expect(future.at(-1)).toBe(present(curve).projected);
		}
		expect(present(good).projected).toBeGreaterThan(present(present(bad).projected));
		expect(present(bad).projected).toBeLessThan(present(bad).registered);
		expect(sparse?.projected).toBeNull();
		expect(sparse?.reminders).toEqual([]);
		expect(good?.reminders.map((r) => r.status)).toEqual(["Satt i kø", "Planlagt"]);
		const user = await t.run((ctx) => ctx.db.query("users").first());
		const event = await t.run((ctx) => ctx.db.get(present(present(seeded.eventIds)[0])));
		await t.run((ctx) =>
			ctx.db.insert("eventReminderDeliveries", {
				eventId: present(present(seeded.eventIds)[0]),
				eventStart: present(event).eventStart,
				kind: "week",
				userId: present(user)._id,
				emailId: "preview-sent",
				sent: true,
				sentAt: now - DAY_IN_MS,
			}),
		);
		const sentCurve = await intern.query(api.engagement.queries.paceCurve, {
			eventId: present(seeded.eventIds[0]),
			now,
		});
		expect(sentCurve?.reminders[0]?.status).toBe("Utsending startet");
		expect(sentCurve?.reminders[0]?.at).toBe(now - DAY_IN_MS);
		vi.unstubAllEnvs();
	});
});
