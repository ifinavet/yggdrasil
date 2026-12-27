import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { asUser, grantRole, insertUser, setup, type TestBackend } from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const NOW = Date.parse("2026-12-20T12:00:00Z");

beforeEach(() => vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
afterEach(() => vi.useRealTimers());

async function board() {
	const { t } = await setup();
	const interviewers = await Promise.all(
		["one@example.test", "two@example.test"].map(async (email) => {
			const user = await insertUser(t, email);
			await grantRole(t, user._id, "internal");
			return { userId: user._id, selectedCalendarIds: [] };
		}),
	);
	const user = await insertUser(t, "admin@example.test");
	await grantRole(t, user._id, "super-admin");
	const admin = asUser(t, user);
	const create = (year: number, term: "spring" | "autumn") =>
		admin.mutation(api.admissions.mutations.createPeriod, {
			semester: { year, term },
			applicationStartAt: NOW - DAY_MS,
			applicationEndAt: NOW + DAY_MS,
			interviewStartAt: NOW + 3 * DAY_MS,
			interviewEndAt: NOW + 9 * DAY_MS,
			interviewers,
		});
	return { t, admin, create };
}

async function semesterOf(t: TestBackend, periodId: Id<"admissionPeriods">) {
	return await t.run(async (ctx) => {
		const period = await ctx.db.get(periodId);
		const semester = period?.semesterId ? await ctx.db.get(period.semesterId) : null;
		return [period?.title, semester?.year, semester?.term];
	});
}

it("links the round to the chosen semester, whatever its dates", async () => {
	const { t, admin, create } = await board();

	const periodId = await create(2027, "spring");
	expect(await semesterOf(t, periodId)).toEqual(["Opptak - Vår 2027", 2027, "spring"]);
	expect(await admin.query(api.admissions.queries.adminOverview, { periodId })).toMatchObject({
		semester: { year: 2027, term: "spring" },
	});

	await admin.mutation(api.admissions.board.updateSettings, {
		periodId,
		expectedRevision: 1,
		settings: {},
		semester: { year: 2026, term: "autumn" },
	});
	expect(await semesterOf(t, periodId)).toEqual(["Opptak - Høst 2026", 2026, "autumn"]);
});

it.each([
	[2026, "spring"],
	[2027, "autumn"],
] as const)("refuses %s %s, which is neither this nor next semester", async (year, term) => {
	const { t, create } = await board();

	await expect(create(year, term)).rejects.toThrow("Velg dette eller neste semester.");
	expect(await t.run((ctx) => ctx.db.query("semesters").collect())).toEqual([]);
});

it("keeps a semester that has an admission round", async () => {
	const { t, admin, create } = await board();
	const periodId = await create(2027, "spring");
	const semesterId = await t.run(async (ctx) => (await ctx.db.get(periodId))?.semesterId);
	if (!semesterId) throw new Error("Expected a semester");

	await expect(
		admin.mutation(api.semesterPlanning.semesters.mutations.deleteSemester, { semesterId }),
	).rejects.toThrow("Semesteret har opptak og kan ikke slettes.");
});

it("links older rounds once", async () => {
	const { t, admin, create } = await board();
	const periodId = await create(2027, "spring");
	await t.run((ctx) => ctx.db.patch(periodId, { semesterId: undefined }));

	expect(await admin.mutation(api.admissions.backfill.linkSemesters, {})).toEqual({ linked: 1 });
	expect((await semesterOf(t, periodId)).slice(1)).toEqual([2026, "autumn"]);
	expect(await admin.mutation(api.admissions.backfill.linkSemesters, {})).toEqual({ linked: 0 });
});
