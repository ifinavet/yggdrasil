import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupIntern } from "../../../test/assistant";
import { insertEvent } from "../../../test/fixtures";
import type { ActionCtx } from "../../functions";
import { eventTraffic } from "./eventTraffic";

const autumn = { semester: "høst", year: 2026 };
type Row = [path: string, source: string | null, visits: number];

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("POSTHOG_PERSONAL_API_KEY", "phx_test");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

function fakeVisits(rows: Row[]) {
	const queries: string[] = [];
	vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
		queries.push(JSON.parse(String(init.body)).query.query);
		return Response.json({ results: rows });
	});
	return queries;
}

async function setupEvents() {
	const { t, companyId, intern } = await setupIntern();
	const insert = (title: string, day: number, overrides = {}) =>
		insertEvent(t, companyId, {
			title,
			slug: `h26-${title.toLowerCase()}`,
			eventStart: Date.UTC(2026, 9, day, 16),
			registrationOpens: Date.UTC(2026, 9, 1, 10),
			participationLimit: 40,
			published: true,
			...overrides,
		});
	const find = () =>
		eventTraffic.find({ runQuery: intern.query } as unknown as ActionCtx, autumn, false);
	return { insert, find };
}

describe("visits on event pages", () => {
	it("adds up both addresses and hides small sources", async () => {
		const { insert, find } = await setupEvents();
		const eventId = await insert("Bedpres", 20);
		await insert("Ukjent", 21);
		const queries = fakeVisits([
			["/events/h26-bedpres", "Direct", 100],
			[`/events/${eventId}`, "Direct", 20],
			["/events/h26-bedpres", "Organic Social", 30],
			["/events/h26-bedpres", "Email", 4],
			["/events/h26-bedpres", null, 2],
			["/events/noe-annet", "Direct", 900],
		]);
		const counts = { registeredCount: 0, participationLimit: 40, waitlistCount: 0 };
		expect(await find()).toMatchObject({
			title: "Besøk på arrangementene høsten 2026",
			data: [
				{
					title: "Bedpres",
					...counts,
					visits: 156,
					sources: { Direct: 120, "Organic Social": 30, Andre: 6 },
				},
				{ title: "Ukjent", ...counts },
			],
		});
		expect(JSON.stringify(await find())).not.toContain("noe-annet");
		expect(queries[0]).toContain(`'/events/${eventId}'`);
		expect(queries[0]).toContain("timestamp >= toDateTime('2026-04-23 00:00:00')");
	});

	it("leaves out visits that are unknown", async () => {
		const { insert, find } = await setupEvents();
		await insert("Bedpres", 20);
		fakeVisits([]);
		const result = await find();
		expect(result).toMatchObject({ data: [{ title: "Bedpres" }] });
		expect(JSON.stringify(result)).not.toContain('"visits"');
	});

	it("gives no registrations for external events", async () => {
		const { insert, find } = await setupEvents();
		await insert("Ekstern", 20, { externalEvent: true });
		fakeVisits([["/events/h26-ekstern", "Direct", 9]]);
		const result = await find();
		expect(result).toMatchObject({ data: [{ externalEvent: true, visits: 9 }] });
		expect(JSON.stringify(result)).not.toContain("registeredCount");
	});

	it("skips drafts and events from the archive without asking PostHog", async () => {
		const { insert, find } = await setupEvents();
		await insert("Utkast", 20, { published: false });
		await insert("Arkiv", 21, { importedTurnout: { registered: 10 } });
		const queries = fakeVisits([]);
		expect(await find()).toEqual([]);
		expect(queries).toEqual([]);
	});

	it("never puts an unsafe address in the query", async () => {
		const { insert, find } = await setupEvents();
		await insert("Bedpres", 20, { slug: "x') OR 1=1 --" });
		const queries = fakeVisits([]);
		await find();
		expect(queries[0]).not.toContain("1=1");
	});

	it("says that the visits are missing without a key", async () => {
		const { insert, find } = await setupEvents();
		await insert("Bedpres", 20);
		vi.stubEnv("POSTHOG_PERSONAL_API_KEY", "");
		expect(await find()).toContain("ikke koblet til");
	});
});
