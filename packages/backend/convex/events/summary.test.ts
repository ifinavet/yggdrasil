import { createReportQuestions } from "@workspace/shared/feedback/report";
import { DAY_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import {
	asUser,
	insertEvent,
	insertMember,
	insertRegistration,
	insertUser,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";

const now = Date.now();

async function setupSummary() {
	const { t, companyId } = await setup();
	const eventId = await insertEvent(t, companyId, { participationLimit: 40 });
	const client = asUser(t, await insertMember(t, "internal", "summary@example.test"));
	const load = () => client.query(api.events.summary.get, { eventId });
	return { t, companyId, eventId, load };
}

async function insertReport(
	t: TestBackend,
	eventId: Id<"events">,
	{
		status = "approved",
		totalResponses = 5,
		scores = [5, 4],
		interests = ["ja", "ja", "nei"],
	}: Partial<Pick<Doc<"feedbackReports">, "status" | "totalResponses">> & {
		scores?: number[];
		interests?: string[];
	} = {},
) {
	const questions = createReportQuestions([
		{ key: "satisfaction", label: "Fornøyd", type: "rating", required: true },
		{ key: "want_to_work", label: "Jobbe her", type: "yesNo", required: true },
	]).map((question) => {
		const answers = question.type === "rating" ? scores.map(String) : interests;
		return {
			...question,
			answered: answers.length,
			buckets: question.buckets.map((bucket) => ({
				...bucket,
				count: answers.filter((answer) => answer === bucket.value).length,
			})),
		};
	});
	await t.run(async (ctx) => {
		const campaignId = await ctx.db.insert("feedbackCampaigns", {
			eventId,
			status: "closed",
			generation: 1,
			opensAt: now,
			closesAt: now,
		});
		await ctx.db.insert("feedbackReports", {
			campaignId,
			eventId,
			eventTitle: "",
			eventStart: now,
			companyName: "",
			recipientEmail: "",
			status,
			questions,
			totalResponses,
			buildCursor: null,
			revision: 1,
			retentionAt: now + DAY_MS,
		});
	});
}

async function registerStudents(
	t: TestBackend,
	eventId: Id<"events">,
	attendance: Doc<"registrations">["attendanceStatus"][],
) {
	for (const [index, attendanceStatus] of attendance.entries()) {
		const user = await insertUser(t, `${eventId}-${index}@example.test`);
		const id = await insertRegistration(t, eventId, user._id, "registered");
		await t.run((ctx) => ctx.db.patch(id, { attendanceStatus }));
	}
}

describe("event summary", () => {
	it("refuses anonymous visitors and students", async () => {
		const { t, eventId } = await setupSummary();
		await expect(t.query(api.events.summary.get, { eventId })).rejects.toThrow();
		const student = asUser(t, await insertUser(t, "student-summary@example.test"));
		await expect(student.query(api.events.summary.get, { eventId })).rejects.toThrow();
	});

	it("starts empty", async () => {
		const { load } = await setupSummary();
		expect(await load()).toEqual({
			registered: 0,
			limit: 40,
			attended: null,
			missingAttendance: 0,
			showUpRate: null,
			report: null,
			previous: null,
		});
	});

	it("counts attendance", async () => {
		const { t, eventId, load } = await setupSummary();
		await registerStudents(t, eventId, ["confirmed", "late", "no_show", undefined]);
		expect(await load()).toMatchObject({ registered: 4, attended: 2, missingAttendance: 1 });
	});

	it("needs three recorded events for a show-up rate", async () => {
		const { t, companyId, load } = await setupSummary();
		const insertStats = async (daysAgo: number, showedUp: number, noShows: number) => {
			const eventStart = now - daysAgo * DAY_MS;
			const eventId = await insertEvent(t, companyId, { eventStart });
			await t.run((ctx) =>
				ctx.db.insert("eventStats", {
					eventId,
					eventStart,
					participationLimit: 10,
					changedAt: 0,
					registered: 10,
					waitlist: 0,
					pending: 0,
					attendanceRecorded: true,
					showedUp,
					noShows,
					filledAt: null,
					lateUnregistrations: 0,
					registrants: [],
				}),
			);
		};
		await insertStats(1, 10, 0);
		await insertStats(2, 8, 2);
		await insertStats(3, 9, 0);
		expect((await load()).showUpRate).toBeNull();
		await insertStats(4, 6, 4);
		expect((await load()).showUpRate).toBe(0.8);
	});

	it.each([
		{ status: "approved", totalResponses: 5, hasWrittenAnswers: true },
		{ status: "approved", totalResponses: 4, hasWrittenAnswers: false },
		{ status: "draft", totalResponses: 9, hasWrittenAnswers: false },
	] as const)(
		"$status report with $totalResponses answers",
		async ({ hasWrittenAnswers, ...report }) => {
			const { t, eventId, load } = await setupSummary();
			await insertReport(t, eventId, report);
			expect((await load()).report).toEqual({
				status: report.status,
				responses: report.totalResponses,
				rating: 4.5,
				workInterest: 2,
				employmentAnswers: 3,
				hasWrittenAnswers,
			});
		},
	);

	it("finds the latest event with an approved report from the same company", async () => {
		const { t, companyId, load } = await setupSummary();
		const otherCompanyId = await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("Missing company");
			const { _id, _creationTime, ...fields } = company;
			return await ctx.db.insert("companies", { ...fields, orgNumber: 1, name: "Annen" });
		});
		const insertHeld = (daysAgo: number, title: string, hostingCompany = companyId) =>
			insertEvent(t, hostingCompany, { eventStart: now - daysAgo * DAY_MS, title });
		const oldest = await insertHeld(300, "Eldst");
		const latest = await insertHeld(200, "Sist");
		await insertReport(t, oldest);
		await insertReport(t, latest, { scores: [], interests: [], totalResponses: 0 });
		await insertReport(t, await insertHeld(100, "Kladd"), { status: "draft" });
		await insertReport(t, await insertHeld(50, "Andre", otherCompanyId));
		await registerStudents(t, latest, ["confirmed", "no_show"]);
		expect((await load()).previous).toEqual({
			eventId: latest,
			title: "Sist",
			eventStart: now - 200 * DAY_MS,
			rating: null,
			workInterest: 0,
			employmentAnswers: 0,
			responses: 0,
			hasWrittenAnswers: false,
			registered: 2,
			attended: 1,
		});
	});
});
