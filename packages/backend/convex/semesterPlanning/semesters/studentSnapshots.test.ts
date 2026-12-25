import { DAY_MS } from "@workspace/shared/time";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	insertSemester,
	insertStudent,
	insertUser,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const { startSnapshots, writeSnapshotBatch } = internal.semesterPlanning.semesters.studentSnapshots;

const SEMESTER_START = Date.parse("2027-01-20T10:00:00Z");

afterEach(() => {
	vi.useRealTimers();
});

async function studentRows(t: TestBackend, semesterId: Id<"semesters">) {
	return t.run((ctx) =>
		ctx.db
			.query("semesterStudentSnapshots")
			.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId))
			.collect(),
	);
}

async function snapshot(t: TestBackend, now: number) {
	vi.useFakeTimers();
	const result = await t.mutation(startSnapshots, { now });
	await t.finishAllScheduledFunctions(vi.runAllTimers);
	vi.useRealTimers();
	return result;
}

async function studentWith(
	t: TestBackend,
	email: string,
	overrides: Parameters<typeof insertStudent>[2],
) {
	const user = await insertUser(t, email);
	return insertStudent(t, user._id, overrides);
}

describe("student snapshot", () => {
	it("freezes programme, degree and study year of each student for the open semester", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });
		const bachelor = await studentWith(t, "a@ifinavet.no", {
			studyProgram: "Informatikk",
			degree: "Bachelor",
			year: 2,
		});
		const master = await studentWith(t, "b@ifinavet.no", {
			studyProgram: "Robotikk",
			degree: "Master",
			year: 1,
		});

		const result = await snapshot(t, SEMESTER_START);

		expect(result.started).toEqual([semesterId]);
		const rows = await studentRows(t, semesterId);
		expect(
			rows
				.map(({ studentId, studyProgram, degree, year }) => ({
					studentId,
					studyProgram,
					degree,
					year,
				}))
				.sort((a, b) => a.studyProgram.localeCompare(b.studyProgram)),
		).toEqual([
			{ studentId: bachelor, studyProgram: "Informatikk", degree: "Bachelor", year: 2 },
			{ studentId: master, studyProgram: "Robotikk", degree: "Master", year: 1 },
		]);
		expect((await t.run((ctx) => ctx.db.get(semesterId)))?.studentSnapshotAt).toBe(SEMESTER_START);
	});

	it("keeps students who graduated within a year with a study year after the degree, and leaves out older graduates", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });
		const recent = await studentWith(t, "a@ifinavet.no", {
			degree: "Bachelor",
			year: 3,
			graduatedAt: SEMESTER_START - 30 * DAY_MS,
		});
		await studentWith(t, "b@ifinavet.no", {
			degree: "Bachelor",
			year: 3,
			graduatedAt: SEMESTER_START - 400 * DAY_MS,
		});

		await snapshot(t, SEMESTER_START);

		const rows = await studentRows(t, semesterId);
		expect(rows.map(({ studentId, year }) => [studentId, year])).toEqual([[recent, 4]]);
	});

	it("writes the snapshot once, and a later run changes nothing", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });
		const studentId = await studentWith(t, "a@ifinavet.no", { year: 2 });
		await snapshot(t, SEMESTER_START);
		await t.run((ctx) => ctx.db.patch(studentId, { year: 3, studyProgram: "Fysikk" }));
		await studentWith(t, "b@ifinavet.no", { year: 1 });

		const second = await snapshot(t, SEMESTER_START + DAY_MS);

		expect(second.started).toEqual([]);
		const rows = await studentRows(t, semesterId);
		expect(rows.map(({ year, studyProgram }) => [year, studyProgram])).toEqual([
			[2, "Informatikk"],
		]);
	});

	it("waits until the semester has started, and skips semesters that are not open", async () => {
		const { t } = await setup();
		const upcoming = await insertSemester(t, { status: "open", firstDate: "2027-01-19" });
		const draft = await insertSemester(t, { year: 2027, term: "autumn", status: "draft" });
		const closed = await insertSemester(t, { year: 2026, term: "autumn", status: "closed" });
		await studentWith(t, "a@ifinavet.no", { year: 2 });

		const early = await snapshot(t, Date.parse("2027-01-18T10:00:00Z"));
		expect(early.started).toEqual([]);

		const started = await snapshot(t, SEMESTER_START);
		expect(started.started).toEqual([upcoming]);
		expect(await studentRows(t, draft)).toEqual([]);
		expect(await studentRows(t, closed)).toEqual([]);
	});

	it.each(["normal", "retry"])("snapshot batches: %s", async (mode) => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });
		const user = await insertUser(t, "a@ifinavet.no");
		await t.run(async (ctx) => {
			for (let count = 0; count < 500; count++) {
				await ctx.db.insert("students", {
					userId: user._id,
					name: `Student ${count}`,
					studyProgram: "Informatikk",
					year: 1,
					degree: "Bachelor",
				});
			}
		});

		const graduate = await studentWith(t, "b@ifinavet.no", {
			graduatedAt: SEMESTER_START - 364 * DAY_MS,
			year: 3,
		});
		if (mode === "retry") {
			vi.useFakeTimers();
			expect(await t.mutation(writeSnapshotBatch, { semesterId, now: SEMESTER_START })).toEqual({
				finished: false,
			});
			expect(await studentRows(t, semesterId)).toHaveLength(500);
			const retry = await t.mutation(writeSnapshotBatch, {
				semesterId,
				now: SEMESTER_START + DAY_MS,
			});
			expect(retry.finished).toBe(true);
			expect(await studentRows(t, semesterId)).toHaveLength(501);
			await t.finishAllScheduledFunctions(vi.runAllTimers);
		} else {
			await snapshot(t, SEMESTER_START);
		}

		const rows = await studentRows(t, semesterId);
		expect(rows).toHaveLength(501);
		expect(rows.map(({ studentId }) => studentId)).toContain(graduate);
		expect(new Set(rows.map(({ studentId }) => studentId)).size).toBe(501);
		expect((await t.run((ctx) => ctx.db.get(semesterId)))?.studentSnapshotAt).toBe(SEMESTER_START);
	});
});
