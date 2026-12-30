import { ADMISSION_CONSENT, hasStatisticsConsent } from "@workspace/shared/admissions";
import {
	countAccepted,
	countApplicants,
	mergeCounts,
	sumAdmissions,
} from "@workspace/shared/insight";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	buildApplicationFields,
	buildPeriodFields,
	buildSubmissionArgs,
} from "../../../test/admissions-fixtures";
import { finishOperation } from "../../../test/admissions-workflow";
import { asUser, grantRole, insertStudent, insertUser, setup } from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";

const repeatLabel = (label: string, count: number) => Array.from({ length: count }, () => label);

afterEach(() => {
	vi.useRealTimers();
});

describe("countApplicants", () => {
	it("merges groups with fewer than five applicants", () => {
		expect(
			countApplicants([
				...repeatLabel("A", 8),
				...repeatLabel("B", 5),
				...repeatLabel("C", 3),
				...repeatLabel("D", 2),
			]),
		).toEqual([
			{ label: "A", count: 8 },
			{ label: "B", count: 5 },
			{ label: "Andre", count: 5 },
		]);
	});

	it("hides the smallest shown group too when the merged group would be under five", () => {
		expect(countApplicants([...repeatLabel("A", 8), ...repeatLabel("B", 5), "C"])).toEqual([
			{ label: "A", count: 8 },
			{ label: "Andre", count: 6 },
		]);
	});

	it.each([
		["no applicants", []],
		["fewer than five applicants", repeatLabel("A", 4)],
		["only small groups", [...repeatLabel("A", 4), ...repeatLabel("B", 4)]],
		["one group that must hide a single applicant", [...repeatLabel("A", 5), "B"]],
	])("shows nothing for %s", (_name, labels) => {
		expect(countApplicants(labels)).toEqual([]);
	});
});

it.each([
	{ applications: 10, accepted: 5, shown: 5 },
	{ applications: 10, accepted: 4, shown: null },
	{ applications: 10, accepted: 6, shown: null },
	{ applications: 10, accepted: 0, shown: null },
	{ applications: 10, accepted: 10, shown: null },
	{ applications: 1, accepted: 1, shown: null },
])("shows $shown when $accepted of $applications accepted", ({ applications, accepted, shown }) => {
	expect(countAccepted(applications, accepted)).toBe(shown);
});

it.each([
	{ name: "no periods", periods: [], total: null },
	{
		name: "periods that all show who accepted",
		periods: [
			{ applications: 20, accepted: 7 },
			{ applications: 15, accepted: 9 },
		],
		total: { applications: 35, accepted: 16 },
	},
	{
		name: "a period that hides who accepted",
		periods: [
			{ applications: 20, accepted: 7 },
			{ applications: 6, accepted: null },
		],
		total: { applications: 26, accepted: null },
	},
])("adds up $name", ({ periods, total }) => {
	expect(sumAdmissions(periods)).toEqual(total);
});

it("adds up periods and keeps the merged group last", () => {
	expect(
		mergeCounts([
			[
				{ label: "A", count: 6 },
				{ label: "Andre", count: 20 },
			],
			[
				{ label: "B", count: 9 },
				{ label: "A", count: 5 },
			],
		]),
	).toEqual([
		{ label: "A", count: 11 },
		{ label: "B", count: 9 },
		{ label: "Andre", count: 20 },
	]);
});

it("counts only applicants who agreed to statistics", () => {
	expect(hasStatisticsConsent(ADMISSION_CONSENT.version)).toBe(true);
	expect(hasStatisticsConsent("admissions-2026-12")).toBe(false);
	expect(hasStatisticsConsent(undefined)).toBe(false);
});

async function openApplication() {
	const { t } = await setup();
	const admin = await insertUser(t, "admin@example.test");
	const applicant = await insertUser(t, "applicant@example.test");
	await insertStudent(t, applicant._id);
	const periodId = await t.run((ctx) =>
		ctx.db.insert("admissionPeriods", buildPeriodFields(admin._id)),
	);
	return { t, student: asUser(t, applicant), periodId };
}

async function createClosedPeriod(applicants: readonly Partial<Doc<"admissionApplications">>[]) {
	vi.useFakeTimers();
	vi.setSystemTime(Date.parse("2026-09-10T12:00:00Z"));
	const { t } = await setup();
	const admin = await insertUser(t, "admin@example.test");
	await grantRole(t, admin._id, "admin");
	const users: Awaited<ReturnType<typeof insertUser>>[] = [];
	for (const [index] of applicants.entries())
		users.push(await insertUser(t, `applicant${index}@example.test`));
	const retentionAt = Date.now() + 1_000;
	const applicationEndAt = Date.now() - 1_000;
	const periodId = await t.run(async (ctx) => {
		const id = await ctx.db.insert(
			"admissionPeriods",
			buildPeriodFields(admin._id, { applicationEndAt, retentionAt }),
		);
		for (const [index, fields] of applicants.entries()) {
			const user = users[index];
			if (!user) throw new Error("missing applicant");
			await ctx.db.insert("admissionApplications", buildApplicationFields(id, user._id, fields));
		}
		return id;
	});
	vi.setSystemTime(retentionAt);
	await t.mutation(internal.admissions.internal.closeExpiredPeriod, { periodId });
	await finishOperation(t, `close-archive:${periodId}`);
	return { t, admin, periodId, applicationEndAt };
}

const consentVersion = ADMISSION_CONSENT.version;
const studentProfile = {
	studyProgram: "Informatikk",
	degree: "Bachelor",
	year: 1,
};
const applicant = { consentVersion, studentProfile, group: "unsure" as const };
const accepting = { ...applicant, offerStatus: "accepted" as const };

it.each([
	["the text shown now", ADMISSION_CONSENT.version, ADMISSION_CONSENT.version],
	["the old text, from a page opened before the change", undefined, "admissions-2026-12"],
])("records that the applicant agreed to %s", async (_name, consentVersion, stored) => {
	const { t, student, periodId } = await openApplication();
	await student.mutation(api.admissions.mutations.saveApplication, {
		...buildSubmissionArgs(periodId, 0),
		consentVersion,
	});
	const [application] = await t.run((ctx) => ctx.db.query("admissionApplications").collect());
	expect(application).toMatchObject({ status: "submitted", consentVersion: stored });
});

it("refuses consent to a text it does not know", async () => {
	const { t, student, periodId } = await openApplication();
	await expect(
		student.mutation(api.admissions.mutations.saveApplication, {
			...buildSubmissionArgs(periodId, 0),
			consentVersion: "something-else",
		}),
	).rejects.toThrow(/Last siden på nytt/);
	expect(await t.run((ctx) => ctx.db.query("admissionApplications").collect())).toEqual([]);
});

describe("closing an admission period", () => {
	it("keeps only anonymous counts, and leaves out applicants who agreed to the old text", async () => {
		const { t, admin, periodId, applicationEndAt } = await createClosedPeriod([
			...Array.from({ length: 5 }, () => applicant),
			...Array.from({ length: 5 }, () => accepting),
			{ ...applicant, offerStatus: "accepted", consentVersion: "admissions-2026-12" },
			{ ...applicant, status: "draft" },
		]);
		const { stored, left, period } = await t.run(async (ctx) => ({
			stored: await ctx.db.query("admissionCounts").collect(),
			left: await ctx.db.query("admissionApplications").collect(),
			period: await ctx.db.get(periodId),
		}));
		expect(left).toEqual([]);
		expect(period?.deletedAt).toEqual(expect.any(Number));
		const counts = {
			applications: 10,
			accepted: 5,
			cohorts: [{ label: "Bachelor 1. år", count: 10 }],
			programs: [{ label: "Informatikk", count: 10 }],
			groups: [{ label: "Usikker ennå", count: 10 }],
		};
		expect(stored).toEqual([
			{ _id: expect.any(String), _creationTime: expect.any(Number), applicationEndAt, ...counts },
		]);

		const { admissions } = await asUser(t, admin).query(api.engagement.insight.students, {
			now: Date.now() + 3_600_000,
		});
		expect(admissions).toEqual([{ code: "H26", ...counts }]);
	});

	it.each([1, 4])("saves nothing for %i applicants, even when all accept", async (count) => {
		const { t, admin } = await createClosedPeriod(Array.from({ length: count }, () => accepting));
		expect(await t.run((ctx) => ctx.db.query("admissionCounts").collect())).toEqual([]);
		const { admissions } = await asUser(t, admin).query(api.engagement.insight.students, {
			now: Date.now() + 3_600_000,
		});
		expect(admissions).toEqual([]);
	});

	it.each([
		{ accepts: 0, others: 5 },
		{ accepts: 1, others: 9 },
		{ accepts: 9, others: 1 },
		{ accepts: 5, others: 0 },
	])(
		"gives the internal role no accepted count when $accepts accept and $others do not",
		async ({ accepts, others }) => {
			const { t } = await createClosedPeriod([
				...Array.from({ length: accepts }, () => accepting),
				...Array.from({ length: others }, () => applicant),
			]);
			const internalUser = await insertUser(t, "internal@example.test");
			await grantRole(t, internalUser._id, "internal");
			const { admissions } = await asUser(t, internalUser).query(api.engagement.insight.students, {
				now: Date.now() + 3_600_000,
			});
			expect(admissions).toMatchObject([{ applications: accepts + others, accepted: null }]);
			const [stored] = await t.run((ctx) => ctx.db.query("admissionCounts").collect());
			expect(stored?.accepted).toBeNull();
		},
	);

	it("saves nothing when nobody agreed to statistics", async () => {
		const { t } = await createClosedPeriod([
			{ ...applicant, consentVersion: "admissions-2026-12" },
		]);
		expect(await t.run((ctx) => ctx.db.query("admissionCounts").collect())).toEqual([]);
	});
});
