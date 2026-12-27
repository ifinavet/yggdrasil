import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertEvent,
	insertSemester,
	insertUser,
	setup,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";

const { pending, runAll } = api.semesterPlanning.semesters.backfill;
const MARCH = Date.parse("2024-03-05T15:15:00Z");
const PERIOD = { firstDate: "2099-01-20", lastDate: "2099-05-05" };

describe("runAll", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("covers deleted rows and keeps the links that exist", async () => {
		const { t, companyId } = await setup();
		const user = await insertUser(t, "leder@ifinavet.no");
		await grantRole(t, user._id, "super-admin");
		const client = asUser(t, user);
		const autumn = await insertSemester(t, { year: 2099, term: "autumn", ...PERIOD });
		const removed = await insertSemester(t, { year: 2024, ...PERIOD });
		await t.run((ctx) => ctx.db.patch(removed, { deletedAt: 1 }));
		const linked = await insertEvent(t, companyId, { eventStart: MARCH, semesterId: autumn });
		const live = await insertEvent(t, companyId, { eventStart: MARCH, semesterId: undefined });
		const deleted = await insertEvent(t, companyId, { eventStart: MARCH, semesterId: undefined });
		await t.run((ctx) => ctx.db.patch(deleted, { deletedAt: 1 }));

		expect(await client.query(pending, {})).toEqual({ events: 2, semesters: 2 });
		await client.mutation(runAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers, 1000);
		expect(await client.query(pending, {})).toEqual({ events: 0, semesters: 0 });

		const [semesters, events] = await t.run(async (ctx) => [
			await ctx.db.query("semesters").collect(),
			await Promise.all([linked, live, deleted].map((id) => ctx.db.get(id))),
		]);
		const spring = semesters.find(({ year, deletedAt }) => year === 2024 && !deletedAt);
		expect(spring).toMatchObject({ term: "spring", status: "closed" });
		expect(events.map((event) => event?.semesterId)).toEqual([autumn, spring?._id, spring?._id]);
		expect(semesters).toHaveLength(3);
		expect(semesters.filter((semester) => "firstDate" in semester)).toEqual([]);
	});
});

it.each(["admin", "internal"] as const)("refuses %s", async (role) => {
	const { t } = await setup();
	const user = await insertUser(t, "ola@ifinavet.no");
	await grantRole(t, user._id, role);

	await expect(asUser(t, user).mutation(runAll, {})).rejects.toThrow("Unauthorized");
	await expect(asUser(t, user).query(pending, {})).rejects.toThrow("Unauthorized");
	await expect(t.mutation(runAll, {})).rejects.toThrow();
});
