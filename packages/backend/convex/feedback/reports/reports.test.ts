import type { EmailEvent, EmailId, SendEmailOptions } from "@convex-dev/resend";
import { NAVET_LOGO_URL } from "@workspace/emails/constants";
import { BIFROST_LOCAL_URL, DEGREES, HUGIN_LOCAL_URL } from "@workspace/shared/constants";
import { defaultFeedbackFields } from "@workspace/shared/feedback";
import {
	calculateHighlightTotals,
	reportAccessDeniedMessage,
} from "@workspace/shared/feedback/report";
import { buildFeedbackReportCsv } from "@workspace/shared/feedback/report-csv";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { toBase64 } from "@workspace/shared/utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertFeedbackResponses } from "../../../test/feedbackResponses";
import {
	asUser,
	grantRole,
	insertAccount,
	insertApplication,
	insertEvent,
	insertMember,
	insertOrganizer,
	insertRegistration,
	insertSemester,
	insertStudent,
	insertUser,
	requireValue,
	setup,
} from "../../../test/fixtures";
import { listAll } from "../../../test/mail";
import { api, internal } from "../../_generated/api";
import { listRecoverableNotices } from "../../events/slack/recovery";
import { hashLinkToken } from "../../lib/tokens";
import { trackedEmail } from "../../lib/trackedEmail";
import { findFollowUpEnd } from "./lifecycle";

const reports = api.feedback.reports;
const jobs = internal.feedback.reports;
const now = Date.UTC(2026, 8, 23, 10);
const token = "a".repeat(43);
const paginationOpts = { cursor: null, numItems: 100 };
async function createReportFixture(count = 2) {
	const { t, companyId } = await setup();
	const user = await insertMember(t, "super-admin", "admin@example.test");
	const client = asUser(t, user);
	const formId = await client.mutation(api.feedback.forms.mutations.saveDraft, {
		name: "Feedback",
		fields: defaultFeedbackFields,
	});
	const formVersionId = await client.mutation(api.feedback.forms.mutations.publish, { formId });
	const eventId = await insertEvent(t, companyId);
	const campaignId = await t.run((ctx) =>
		ctx.db.insert("feedbackCampaigns", {
			eventId,
			formVersionId,
			status: "closed",
			opensAt: now - 14 * 86400000,
			closesAt: now,
			closedAt: now,
			retentionAt: now + 86400000,
			generation: 1,
		}),
	);
	await t.run(async (ctx) => {
		await insertFeedbackResponses(ctx, {
			campaignId,
			formVersionId,
			userId: user._id,
			count,
			submittedAt: now - 1,
		});
	});
	async function prepare() {
		const reportId = await client.mutation(reports.build.prepare, { campaignId });
		let cursor: string | null = null;
		for (;;) {
			await t.mutation(jobs.build.buildReportBatch, { reportId, cursor });
			const report = await t.run((ctx) => ctx.db.get(reportId));
			if (report?.status !== "building") break;
			cursor = report.buildCursor;
		}
		return reportId;
	}
	return { t, client, user, eventId, campaignId, companyId, formId, formVersionId, prepare };
}
async function createQueuedReport(f: Awaited<ReturnType<typeof createReportFixture>>) {
	const reportId = await f.prepare();
	await f.client.mutation(reports.mutations.approve, {
		reportId,
		revision: 0,
		recipientEmail: "contact@example.test",
	});
	await f.t.mutation(jobs.messages.enqueue, {
		reportId,
		token,
		url: `${HUGIN_LOCAL_URL}/report#token=${token}`,
		html: "report",
	});
	return reportId;
}
const resendApiKey = trackedEmail.config.apiKey;
beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(now);
	vi.stubEnv("APP_ENV", "local");
	vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	trackedEmail.config.apiKey = resendApiKey;
});

describe("company feedback reports", () => {
	it("snapshots the dashboard's degree, program and year statistics without exposing participants", async () => {
		const f = await createReportFixture();
		const program = "Informatikk: programmering og systemarkitektur";
		const studentId = await insertStudent(f.t, f.user._id, { studyProgram: program, year: 2 });
		await insertRegistration(f.t, f.eventId, f.user._id, "registered");
		const second = await insertUser(f.t, "second@example.test");
		await insertStudent(f.t, second._id, { studyProgram: program, year: 2 });
		await insertRegistration(f.t, f.eventId, second._id, "registered");
		const third = await insertUser(f.t, "third@example.test");
		await insertStudent(f.t, third._id, {
			studyProgram: "Design",
			year: 1,
			degree: DEGREES.aarsstudium,
		});
		await insertRegistration(f.t, f.eventId, third._id, "registered");
		const unknown = await insertUser(f.t, "unknown@example.test");
		await insertRegistration(f.t, f.eventId, unknown._id, "registered");
		const waiting = await insertUser(f.t, "waiting@example.test");
		await insertRegistration(f.t, f.eventId, waiting._id, "waitlist");
		const dashboard = await f.client.query(api.events.registrations.queries.getRegistrantsInfo, {
			eventIdentifier: f.eventId,
		});
		expect(dashboard).toEqual({
			bachelor: { [toBase64(program)]: { "2": 2 } },
			aarsstudium: { [toBase64("Design")]: { "1": 1 } },
		});
		const reportId = await createQueuedReport(f);
		await f.t.run((ctx) => ctx.db.patch(studentId, { year: 3 }));
		const preview = await f.client.query(reports.queries.getEventReport, { eventId: f.eventId });
		expect(preview?.enabled && preview.report?.registrants).toEqual(dashboard);
		const page = await f.t.action(reports.public.resolveReport, { token });
		expect(page?.report.registrants).toEqual(dashboard);
		expect(JSON.stringify(page)).not.toContain(f.user._id);
		expect(JSON.stringify(page)).not.toContain("second@example.test");
		expect(buildFeedbackReportCsv(requireValue(page).report, requireValue(page).answers)).toContain(
			`Grad: Bachelor;${program}, år 2;2`,
		);
		expect(buildFeedbackReportCsv(requireValue(page).report, requireValue(page).answers)).toContain(
			`Grad: ${DEGREES.aarsstudium};Design, år 1;1`,
		);
		expect(await f.t.run((ctx) => ctx.db.get(reportId))).toMatchObject({ registrants: dashboard });
	});

	it("materializes all pages once with individual text entries and exact default questions", async () => {
		const f = await createReportFixture(28);
		const reportId = await f.prepare();
		const scheduled = await f.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		const alerts = scheduled.filter(({ name }) => name.includes("notifications:sendMessage"));
		expect(alerts).toHaveLength(1);
		expect(alerts[0]?.args[0]).toMatchObject({
			channel: SYSTEM_ALERTS_CHANNEL,
			text: expect.stringContaining("📊 *Feedbackrapporten er klar til gjennomgang*"),
		});
		expect(alerts[0]?.args[0].text).toContain("Testarrangement");
		expect(alerts[0]?.args[0].text).toContain(`/events/${f.eventId}/report`);
		expect(await f.client.mutation(reports.build.prepare, { campaignId: f.campaignId })).toBe(
			reportId,
		);
		await f.t.mutation(jobs.build.buildReportBatch, { reportId, cursor: null });
		const result = await f.client.query(reports.queries.getEventReport, { eventId: f.eventId });
		expect(result?.enabled && result.report).toMatchObject({
			status: "draft",
			totalResponses: 28,
			recipientEmail: "",
		});
		if (!result?.enabled || !result.report) throw new Error("Missing report");
		expect(result.report.questions.map((q) => q.label)).toEqual(
			defaultFeedbackFields.map((q) => q.label),
		);
		expect(calculateHighlightTotals(result.report.questions)).toEqual({
			ratingSum: 112,
			ratings: 28,
			workInterest: 14,
			employmentAnswers: 28,
		});
		const answers = await f.client.query(reports.queries.getReportAnswers, {
			reportId,
			paginationOpts,
		});
		expect(answers.page).toHaveLength(84);
		expect(answers.page[0]).not.toHaveProperty("responseId");
		await f.client.mutation(api.feedback.forms.mutations.saveDraft, {
			formId: f.formId,
			name: "Changed",
			fields: [defaultFeedbackFields[0]],
		});
		expect(await f.client.query(reports.queries.getEventReport, { eventId: f.eventId })).toEqual(
			result,
		);
	});
	it("hides individual text answers and locks the exact preview and recipient on approval", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		const answers = await f.client.query(reports.queries.getReportAnswers, {
			reportId,
			paginationOpts,
		});
		const hidden = answers.page[0];
		await f.client.mutation(reports.mutations.setAnswerVisibility, {
			reportId,
			revision: 0,
			answerId: hidden.id,
			visible: false,
		});
		await expect(
			f.client.mutation(reports.mutations.approve, {
				reportId,
				revision: 0,
				recipientEmail: "contact@example.test",
			}),
		).rejects.toThrow("endret");
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 1,
			recipientEmail: "contact@example.test",
		});
		await expect(
			f.client.mutation(reports.mutations.setAnswerVisibility, {
				reportId,
				revision: 2,
				answerId: hidden.id,
				visible: true,
			}),
		).rejects.toThrow("godkjent");
		await f.t.mutation(jobs.messages.enqueue, { reportId, token, url: "link", html: "report" });
		await f.t.mutation(jobs.messages.enqueue, {
			reportId,
			token: "b".repeat(43),
			url: "different",
			html: "different",
		});
		const page = await f.t.action(reports.public.resolveReport, { token });
		expect(page?.answers).toHaveLength(3);
		expect(page?.answers.some((answer) => answer.text === hidden.text)).toBe(false);
		expect(page?.answers.some((answer) => answer.fieldKey === "word_of_mouth")).toBe(false);
		expect(page?.report.questions.some((question) => question.key === "word_of_mouth")).toBe(false);
		expect(
			(
				await f.client.query(reports.queries.getReportAnswers, { reportId, paginationOpts })
			).page.some((answer) => answer.fieldKey === "word_of_mouth"),
		).toBe(true);
		expect(page?.report).not.toHaveProperty("recipientEmail");
		expect(page?.report).not.toHaveProperty("approvedBy");
		expect(page?.report).not.toHaveProperty("campaignId");
		if (!page) throw new Error("Missing public report");
		expect(buildFeedbackReportCsv(page.report, page.answers)).not.toContain(hidden.text);
		expect(
			await f.t.run((ctx) => ctx.db.query("feedbackReportLocalEmails").collect()),
		).toHaveLength(1);
		expect(await f.t.run((ctx) => ctx.db.get(reportId))).toMatchObject({
			tokenHash: await hashLinkToken(token),
			revision: 2,
		});
	});
	it("gives companies no way to join the answers of one student", async () => {
		const f = await createReportFixture(28);
		const reportId = await createQueuedReport(f);
		const companyReport = requireValue(await f.t.action(reports.public.resolveReport, { token }));
		const stored = await f.t.run((ctx) => ctx.db.query("feedbackReportAnswers").collect());
		const publicText = JSON.stringify(companyReport);
		for (const { _id, responseId } of stored) {
			expect(publicText).not.toContain(_id);
			expect(publicText).not.toContain(responseId);
		}
		const listNumbers = (fieldKey: string) =>
			companyReport.answers
				.filter((answer) => answer.fieldKey === fieldKey)
				.map(({ text }) => text.replaceAll(/\D/g, ""));
		expect(listNumbers("toughts")).toHaveLength(28);
		expect(listNumbers("toughts")).not.toEqual(listNumbers("improvements"));
		expect(Object.keys(companyReport.answers[0]).sort()).toEqual([
			"fieldKey",
			"filterValues",
			"id",
			"text",
			"visible",
		]);
		expect(await f.client.query(reports.queries.getCompanyReport, { reportId })).toEqual(
			companyReport,
		);
	});
	it("stops filtering when hidden answers leave a small group", async () => {
		const f = await createReportFixture(10);
		const reportId = await f.prepare();
		const readReport = async () =>
			requireValue(await f.client.query(reports.queries.getCompanyReport, { reportId }));
		const fullReport = await readReport();
		expect(fullReport.filters.map(({ id }) => id)).toEqual(["rating", "yesNo"]);
		const answers = await f.client.query(reports.queries.getReportAnswers, {
			reportId,
			paginationOpts,
		});
		const hidden = requireValue(answers.page.find(({ fieldKey }) => fieldKey === "toughts"));
		await f.client.mutation(reports.mutations.setAnswerVisibility, {
			reportId,
			revision: 0,
			answerId: hidden.id,
			visible: false,
		});
		const { report, answers: sharedAnswers, filters } = await readReport();
		const comments = sharedAnswers.filter(({ fieldKey }) => fieldKey === "toughts");
		expect(filters).toHaveLength(2);
		expect(comments).toHaveLength(9);
		expect(comments.every(({ filterValues }) => filterValues === undefined)).toBe(true);
		expect(report.questions.find(({ key }) => key === "toughts")?.answered).toBe(9);
	});
	it("keeps the company preview internal", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		await expect(f.t.query(reports.queries.getCompanyReport, { reportId })).rejects.toThrow();
		const outsider = asUser(f.t, await insertUser(f.t, "outsider@example.test"));
		await expect(outsider.query(reports.queries.getCompanyReport, { reportId })).rejects.toThrow(
			reportAccessDeniedMessage,
		);
		await f.t.run((ctx) => ctx.db.delete(reportId));
		expect(await f.client.query(reports.queries.getCompanyReport, { reportId })).toBeNull();
	});
	it("denies revoked, expired, malformed and unknown links", async () => {
		const f = await createReportFixture();
		const reportId = await createQueuedReport(f);
		expect(await f.t.action(reports.public.resolveReport, { token })).not.toBeNull();
		for (const invalid of ["", "short", "b".repeat(43)])
			expect(await f.t.action(reports.public.resolveReport, { token: invalid })).toBeNull();
		vi.setSystemTime(now + 86400000);
		expect(await f.t.action(reports.public.resolveReport, { token })).toBeNull();
		vi.setSystemTime(now);
		await f.client.mutation(reports.mutations.revoke, { reportId, revision: 1 });
		expect(await f.t.action(reports.public.resolveReport, { token })).toBeNull();
	});
	it("sends a revoked report to a new recipient with a new link", async () => {
		const f = await createReportFixture();
		const reportId = await createQueuedReport(f);
		await f.client.mutation(reports.mutations.revoke, { reportId, revision: 1 });
		const hidden = (
			await f.client.query(reports.queries.getReportAnswers, { reportId, paginationOpts })
		).page.find((answer) => answer.fieldKey === "toughts");
		if (!hidden) throw new Error("Missing text answer");
		await f.client.mutation(reports.mutations.setAnswerVisibility, {
			reportId,
			revision: 2,
			answerId: hidden.id,
			visible: false,
		});
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 3,
			recipientEmail: "company@example.test",
		});
		const report = await f.t.run((ctx) => ctx.db.get(reportId));
		expect(report).toMatchObject({
			status: "approved",
			recipientEmail: "company@example.test",
			deliveryStatus: "pending",
			deliveryAttempt: 1,
		});
		expect(report?.emailId).toBeUndefined();
		expect(
			await f.t.run(async (ctx) => {
				const event = await ctx.db.get(f.eventId);
				if (!event) throw new Error("Missing event");
				return findFollowUpEnd(ctx, event);
			}),
		).toBeNull();
		const newToken = "b".repeat(43);
		await f.t.mutation(jobs.messages.enqueue, {
			reportId,
			token: newToken,
			url: "link",
			html: "report",
		});
		expect(await f.t.action(reports.public.resolveReport, { token })).toBeNull();
		const page = await f.t.action(reports.public.resolveReport, {
			token: newToken,
		});
		expect(page?.answers.some((answer) => answer.text === hidden.text)).toBe(false);
		const emails = await f.t.run((ctx) => ctx.db.query("feedbackReportLocalEmails").collect());
		expect(emails.map((email) => email.to)).toEqual([
			"contact@example.test",
			"company@example.test",
		]);
		await f.client.mutation(reports.mutations.revoke, { reportId, revision: 4 });
		vi.setSystemTime(now + 86400000);
		await expect(
			f.client.mutation(reports.mutations.approve, {
				reportId,
				revision: 5,
				recipientEmail: "company@example.test",
			}),
		).rejects.toThrow("anonymisert");
	});
	it("requires an internal role", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		await expect(
			f.t.query(reports.queries.getEventReport, { eventId: f.eventId }),
		).rejects.toThrow();
		const organizer = await insertUser(f.t, "organizer@example.test");
		await insertOrganizer(f.t, f.eventId, organizer._id);
		expect(
			await asUser(f.t, organizer).query(reports.queries.getEventReport, { eventId: f.eventId }),
		).toEqual({ enabled: false, canView: false });
		const internal = await insertUser(f.t, "internal@example.test");
		const client = asUser(f.t, internal);
		expect(await client.query(reports.queries.getEventReport, { eventId: f.eventId })).toEqual({
			enabled: false,
			canView: false,
		});
		await expect(
			client.query(reports.queries.getReportAnswers, { reportId, paginationOpts }),
		).rejects.toThrow(reportAccessDeniedMessage);
		await grantRole(f.t, internal._id, "internal");
		expect(
			await client.query(reports.queries.getEventReport, { eventId: f.eventId }),
		).toMatchObject({ enabled: true, campaignId: f.campaignId });
		expect(
			await client.query(reports.queries.getReportAnswers, { reportId, paginationOpts }),
		).toMatchObject({ isDone: true });
	});
	it("refuses premature, retained and expired campaigns, empty reports, and invalid recipients", async () => {
		const f = await createReportFixture(0);
		for (const status of ["open", "scheduled", "cancelled"] as const) {
			await f.t.run((ctx) => ctx.db.patch(f.campaignId, { status }));
			await expect(f.prepare()).rejects.toThrow("avsluttet");
		}
		await f.t.run((ctx) => ctx.db.patch(f.campaignId, { status: "closed", retainedAt: now }));
		await expect(f.prepare()).rejects.toThrow("avsluttet");
		await f.t.run((ctx) => ctx.db.patch(f.campaignId, { retainedAt: undefined, retentionAt: now }));
		await expect(f.prepare()).rejects.toThrow("anonymisert");
		await f.t.run((ctx) => ctx.db.patch(f.campaignId, { retentionAt: now + 86400000 }));
		const reportId = await f.prepare();
		await expect(
			f.client.mutation(reports.mutations.approve, {
				reportId,
				revision: 0,
				recipientEmail: "contact@example.test",
			}),
		).rejects.toThrow("ingen svar");
		const another = await createReportFixture();
		const siblingReportId = await another.prepare();
		await expect(
			another.client.mutation(reports.mutations.approve, {
				reportId: siblingReportId,
				revision: 0,
				recipientEmail: "bad",
			}),
		).rejects.toThrow("gyldig");
	});
	it("retries a failed delivery with the same locked snapshot", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 0,
			recipientEmail: "contact@example.test",
		});
		await f.t.run((ctx) => ctx.db.patch(reportId, { deliveryStatus: "failed" }));
		await f.client.mutation(reports.mutations.retryDelivery, { reportId, revision: 1 });
		await f.t.action(jobs.mail.sendReportEmail, { reportId });
		const captures = await f.t.run((ctx) => ctx.db.query("feedbackReportLocalEmails").collect());
		expect(captures).toHaveLength(1);
		expect(captures[0].to).toBe("contact@example.test");
		expect(captures[0].html).toContain("Se rapporten");
		expect(captures[0].html).not.toContain(".webp");
		expect(captures[0].html).toContain("mailto:arrangement@ifinavet.no");
		expect(captures[0].html.split(NAVET_LOGO_URL)).toHaveLength(2);
		const generatedToken = new URLSearchParams(new URL(captures[0].url).hash.slice(1)).get("token");
		expect(generatedToken).toHaveLength(43);
		await f.t.action(jobs.mail.sendReportEmail, { reportId });
		expect(
			await f.t.run((ctx) => ctx.db.query("feedbackReportLocalEmails").collect()),
		).toHaveLength(1);
	});
	it("anonymizes the written answers after 18 months, and keeps them readable", async () => {
		const f = await createReportFixture(60);
		const [firstName, lastName] = ["Kristoffer", "Granheim"];
		const attendee = await insertUser(f.t, "attendee@example.test", { firstName, lastName });
		await insertRegistration(f.t, f.eventId, attendee._id, "registered");
		await f.t.run(async (ctx) => {
			const [response] = await ctx.db.query("formResponses").collect();
			await ctx.db.patch(response._id, {
				data: { ...response.data, toughts: `Takk til ${firstName} ${lastName} for praten` },
			});
		});
		const reportId = await createQueuedReport(f);
		const listTexts = async () =>
			(await f.t.run((ctx) => ctx.db.query("feedbackReportAnswers").collect())).map(
				({ text }) => text,
			);
		const texts = await listTexts();
		expect(texts).toContain(`Takk til ${firstName} ${lastName} for praten`);

		vi.setSystemTime(now + 86400000 - 1);
		await f.t.mutation(jobs.build.expireReport, { reportId });
		expect(await listTexts()).toEqual(texts);

		vi.setSystemTime(now + 86400000);
		await f.t.mutation(jobs.build.expireReport, { reportId });
		await f.t.finishAllScheduledFunctions(vi.runAllTimers);

		const keptTexts = await listTexts();
		expect(keptTexts).toHaveLength(texts.length);
		expect(keptTexts.join(" ")).not.toContain(lastName);
		expect(keptTexts.filter((text) => text.startsWith("Mer tid"))).toHaveLength(60);
		const rows = await f.t.run(async (ctx) => ({
			responses: await ctx.db.query("formResponses").collect(),
			invites: await ctx.db.query("feedbackInvites").collect(),
			captures: await ctx.db.query("feedbackReportLocalEmails").collect(),
			campaign: await ctx.db.get(f.campaignId),
			report: await ctx.db.get(reportId),
		}));
		expect(rows.responses).toHaveLength(60);
		expect(JSON.stringify(rows.responses)).not.toContain(lastName);
		expect(rows.responses[0].data).toMatchObject({ satisfaction: 5, want_to_work: "ja" });
		expect(rows.invites.some(({ userId }) => userId)).toBe(false);
		expect(rows.captures).toEqual([]);
		expect(rows.campaign?.retainedAt).toBeGreaterThanOrEqual(now + 86400000);
		expect(rows.report?.recipientEmail).toBe("");
		expect(rows.report?.tokenHash).toBeUndefined();
		expect(
			(await f.client.query(reports.queries.getReportAnswers, { reportId, paginationOpts })).page,
		).toHaveLength(100);
		expect(await f.t.action(reports.public.resolveReport, { token })).toBeNull();
	});

	it.each([
		{ deliveryStatus: undefined, status: "revoked" },
		{ deliveryStatus: "failed", status: "revoked" },
		{ deliveryStatus: "delivered", status: "approved" },
	] as const)(
		"ends as $status when delivery was $deliveryStatus",
		async ({ deliveryStatus, status }) => {
			const f = await createReportFixture(1);
			const reportId = await createQueuedReport(f);
			await f.t.run((ctx) => ctx.db.patch(reportId, { status: "approved", deliveryStatus }));
			vi.setSystemTime(now + 86400000);
			await f.t.mutation(jobs.build.expireReport, { reportId });
			expect((await f.t.run((ctx) => ctx.db.get(reportId)))?.status).toBe(status);
		},
	);
});

describe("live internal report", () => {
	it("aggregates responses while the campaign is open without materializing a report", async () => {
		const f = await createReportFixture();
		await f.t.run((ctx) => ctx.db.patch(f.campaignId, { status: "open", closedAt: undefined }));
		const initialReport = await f.client.query(reports.live.getLiveReport, { eventId: f.eventId });
		expect(initialReport).toMatchObject({ campaignStatus: "open", report: { totalResponses: 2 } });
		if (!initialReport) throw new Error("Missing live report");
		expect(initialReport.report.questions.map((q) => q.label)).toEqual(
			defaultFeedbackFields.map((q) => q.label),
		);
		expect(initialReport.answers.every((answer) => answer.visible)).toBe(true);
		expect(initialReport.answers[0]).not.toHaveProperty("responseId");
		await f.t.run((ctx) =>
			insertFeedbackResponses(ctx, {
				campaignId: f.campaignId,
				formVersionId: f.formVersionId,
				userId: f.user._id,
				count: 1,
				submittedAt: now,
			}),
		);
		const updatedReport = await f.client.query(reports.live.getLiveReport, { eventId: f.eventId });
		expect(updatedReport?.report.totalResponses).toBe(3);
		expect(updatedReport?.answers.length).toBe(initialReport.answers.length + 3);
		expect(calculateHighlightTotals(updatedReport?.report.questions ?? [])).toMatchObject({
			ratingSum: 13,
			ratings: 3,
		});
		expect(await f.t.run((ctx) => ctx.db.query("feedbackReports").collect())).toEqual([]);
	});
	it("is null without an internal role or a campaign", async () => {
		const f = await createReportFixture();
		const outsider = await insertUser(f.t, "outsider@example.test");
		expect(
			await asUser(f.t, outsider).query(reports.live.getLiveReport, { eventId: f.eventId }),
		).toBeNull();
		const otherEventId = await insertEvent(f.t, f.companyId);
		expect(await f.client.query(reports.live.getLiveReport, { eventId: otherEventId })).toBeNull();
	});
	it("tolerates a missing logo or company and rejects a corrupt form version", async () => {
		const f = await createReportFixture();
		await f.t.run(async (ctx) => {
			const company = await ctx.db.get(f.companyId);
			if (company) await ctx.db.delete(company.logo);
		});
		expect(
			(await f.client.query(reports.live.getLiveReport, { eventId: f.eventId }))?.report,
		).toMatchObject({ companyName: "Testbedrift", companyLogoUrl: null });
		await f.t.run((ctx) => ctx.db.delete(f.companyId));
		expect(
			(await f.client.query(reports.live.getLiveReport, { eventId: f.eventId }))?.report,
		).toMatchObject({ companyName: "", companyLogoUrl: null });
		await f.t.run(async (ctx) => {
			const fields = await ctx.db.query("formFields").collect();
			for (const field of fields) await ctx.db.delete(field._id);
		});
		await expect(
			f.client.query(reports.live.getLiveReport, { eventId: f.eventId }),
		).rejects.toThrow("Skjemaversjonen er ugyldig.");
	});
});

describe("report boundary cases", () => {
	it("prefills the event contact and tolerates a missing logo and legacy retention dates", async () => {
		const f = await createReportFixture();
		const semesterId = await insertSemester(f.t);
		await insertApplication(f.t, semesterId, { eventId: f.eventId });
		await f.t.run(async (ctx) => {
			const company = await ctx.db.get(f.companyId);
			if (company) await ctx.db.delete(company.logo);
			await ctx.db.patch(f.campaignId, { retentionAt: undefined, closedAt: undefined });
		});
		const reportId = await f.prepare();
		const result = await f.client.query(reports.queries.getEventReport, { eventId: f.eventId });
		expect(result?.enabled && result.report).toMatchObject({
			recipientEmail: "ingrid@fjordkode.no",
			companyLogoUrl: null,
		});
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 0,
			recipientEmail: "ingrid@fjordkode.no",
		});
		await f.t.mutation(jobs.messages.enqueue, { reportId, token, url: "link", html: "report" });
		expect(
			(await f.t.action(reports.public.resolveReport, { token }))?.report.companyLogoUrl,
		).toBeNull();
	});
	it("handles missing records and invalid pinned fields without creating partial reports", async () => {
		for (const missing of ["campaign", "version", "event", "company", "fields"] as const) {
			const f = await createReportFixture();
			await f.t.run(async (ctx) => {
				if (missing === "campaign") await ctx.db.delete(f.campaignId);
				if (missing === "version") await ctx.db.patch(f.campaignId, { formVersionId: undefined });
				if (missing === "event") await ctx.db.delete(f.eventId);
				if (missing === "company") await ctx.db.delete(f.companyId);
				if (missing === "fields") {
					const fields = await ctx.db.query("formFields").collect();
					for (const field of fields) await ctx.db.delete(field._id);
				}
			});
			await expect(f.prepare()).rejects.toThrow();
			expect(await f.t.run((ctx) => ctx.db.query("feedbackReports").collect())).toEqual([]);
		}
	});
	it("links completed reports to the hosted Bifrost when not running locally", async () => {
		vi.stubEnv("APP_ENV", "test");
		vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");
		const f = await createReportFixture(1);
		await f.prepare();
		const scheduled = await f.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		const alert = scheduled.find(({ name }) => name.includes("notifications:sendMessage"));
		expect(alert?.args[0].text).toContain("https://bifrost.ifinavet.no/events/");
	});
	it("posts the same report alert when it is sent and when it is recovered", async () => {
		const f = await createReportFixture(1);
		await f.t.run((ctx) =>
			ctx.db.patch(f.eventId, { title: "<Kode> & kaffe", feedbackEnabled: true }),
		);
		const reportId = await f.prepare();
		const scheduled = await f.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		const sent = scheduled.find(({ name }) => name.includes("notifications:sendMessage"))?.args[0];
		await f.t.run(async (ctx) => {
			await listRecoverableNotices(ctx, requireValue(await ctx.db.get(f.eventId)), [], now);
		});
		const recovered = await f.t.run((ctx) => ctx.db.query("slackSystemDeliveries").unique());
		const alert = {
			channel: SYSTEM_ALERTS_CHANNEL,
			clientMsgId: `feedback-report-${reportId}`,
			text: `📊 *Feedbackrapporten er klar til gjennomgang*\n*Arrangement:* &lt;Kode&gt; &amp; kaffe\n<${BIFROST_LOCAL_URL}/events/${f.eventId}/report|Åpne rapporten>`,
		};
		expect(sent).toEqual(alert);
		expect(recovered).toMatchObject(alert);
	});
	it("links the report alert by event id when the event is gone", async () => {
		const f = await createReportFixture(1);
		const reportId = await f.client.mutation(reports.build.prepare, { campaignId: f.campaignId });
		await f.t.run((ctx) => ctx.db.delete(f.eventId));
		await f.t.mutation(jobs.build.buildReportBatch, { reportId, cursor: null });
		const scheduled = await f.t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		const alert = scheduled.find(({ name }) => name.includes("notifications:sendMessage"));
		expect(alert?.args[0].text).toContain("*Arrangement:* Testarrangement\n");
		expect(alert?.args[0].text).toContain(`${BIFROST_LOCAL_URL}/events/${f.eventId}/report|`);
	});
	it("prepares closed reports and ignores stale or expired batch jobs", async () => {
		const f = await createReportFixture();
		expect(
			await f.client.query(reports.queries.getEventReport, { eventId: f.eventId }),
		).toMatchObject({ report: null });
		await f.t.mutation(jobs.build.prepareClosedReport, { campaignId: f.campaignId });
		const report = await f.t.run((ctx) => ctx.db.query("feedbackReports").first());
		if (!report) throw new Error("Missing report");
		await f.t.mutation(jobs.build.buildReportBatch, { reportId: report._id, cursor: "stale" });
		expect(await f.t.run((ctx) => ctx.db.get(report._id))).toMatchObject({
			totalResponses: 0,
			status: "building",
		});
		vi.setSystemTime(report.retentionAt);
		await f.t.mutation(jobs.build.buildReportBatch, { reportId: report._id, cursor: null });
		expect(await f.t.run((ctx) => ctx.db.get(report._id))).toMatchObject({ totalResponses: 0 });
		await f.t.run((ctx) => ctx.db.delete(report._id));
		await f.t.mutation(jobs.build.buildReportBatch, { reportId: report._id, cursor: null });
		await f.t.mutation(jobs.build.expireReport, { reportId: report._id });
		await f.t.mutation(jobs.messages.failed, { reportId: report._id });
		await f.t.mutation(jobs.messages.enqueue, { reportId: report._id, token, url: "", html: "" });
		expect(await f.t.query(jobs.messages.getDelivery, { reportId: report._id })).toBeNull();
		await expect(
			f.client.query(reports.queries.getReportAnswers, { reportId: report._id, paginationOpts }),
		).rejects.toThrow("finnes ikke");
		await expect(
			f.client.mutation(reports.mutations.revoke, { reportId: report._id, revision: 0 }),
		).rejects.toThrow("finnes ikke");
		await f.t.run((ctx) => ctx.db.delete(f.campaignId));
		expect(await f.client.query(reports.queries.getEventReport, { eventId: f.eventId })).toBeNull();
	});
	it("enforces revision, state, expiry and answer ownership on every mutation", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		const answers = await f.client.query(reports.queries.getReportAnswers, {
			reportId,
			paginationOpts,
		});
		await expect(
			f.client.mutation(reports.mutations.retryDelivery, { reportId, revision: 0 }),
		).rejects.toThrow("kan ikke");
		await expect(
			f.client.mutation(reports.mutations.revoke, { reportId, revision: 0 }),
		).rejects.toThrow("ikke delt");
		await f.t.run((ctx) => ctx.db.delete(answers.page[0].id));
		await expect(
			f.client.mutation(reports.mutations.setAnswerVisibility, {
				reportId,
				revision: 0,
				answerId: answers.page[0].id,
				visible: false,
			}),
		).rejects.toThrow("finnes ikke");
		const secondReportId = await f.t.run(async (ctx) => {
			const original = await ctx.db.get(reportId);
			if (!original) throw new Error("Missing report");
			const { _id, _creationTime, ...fields } = original;
			return ctx.db.insert("feedbackReports", fields);
		});
		await expect(
			f.client.mutation(reports.mutations.setAnswerVisibility, {
				reportId: secondReportId,
				revision: 0,
				answerId: answers.page[1].id,
				visible: false,
			}),
		).rejects.toThrow("finnes ikke");
		vi.setSystemTime(now + 86400000);
		await expect(
			f.client.mutation(reports.mutations.revoke, { reportId, revision: 0 }),
		).rejects.toThrow("anonymisert");
		vi.setSystemTime(now);
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 0,
			recipientEmail: "contact@example.test",
		});
		await expect(
			f.client.mutation(reports.mutations.approve, {
				reportId,
				revision: 1,
				recipientEmail: "different@example.test",
			}),
		).rejects.toThrow("allerede");
		await expect(
			f.client.mutation(reports.mutations.retryDelivery, { reportId, revision: 1 }),
		).rejects.toThrow("kan ikke");
	});
	it("rejects retained and removed campaigns and unapproved token records", async () => {
		const f = await createReportFixture();
		const reportId = await createQueuedReport(f);
		await f.t.run((ctx) => ctx.db.patch(reportId, { status: "draft" }));
		expect(await f.t.action(reports.public.resolveReport, { token })).toBeNull();
		await f.t.run((ctx) => ctx.db.patch(reportId, { status: "approved" }));
		await f.t.run((ctx) => ctx.db.patch(f.campaignId, { retainedAt: now }));
		expect(await f.t.action(reports.public.resolveReport, { token })).toBeNull();
		await f.t.run((ctx) => ctx.db.delete(f.campaignId));
		expect(await f.t.action(reports.public.resolveReport, { token })).toBeNull();
	});
	it("handles rendering/configuration failures without unlocking approved reports", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		await f.t.mutation(jobs.messages.enqueue, { reportId, token, url: "", html: "" });
		await f.t.mutation(jobs.messages.failed, { reportId });
		expect(await f.t.query(jobs.messages.getDelivery, { reportId })).toBeNull();
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 0,
			recipientEmail: "contact@example.test",
		});
		vi.stubEnv("APP_ENV", "test");
		trackedEmail.config.apiKey = "";
		await f.t.action(jobs.mail.sendReportEmail, { reportId });
		expect(await f.t.run((ctx) => ctx.db.get(reportId))).toMatchObject({
			status: "approved",
			deliveryStatus: "failed",
		});
		await f.client.mutation(reports.mutations.retryDelivery, { reportId, revision: 1 });
		vi.stubEnv("APP_ENV", "local");
		await f.t.action(jobs.mail.sendReportEmail, { reportId });
		await f.t.mutation(jobs.messages.failed, { reportId });
		expect(await f.t.run((ctx) => ctx.db.get(reportId))).toMatchObject({
			deliveryStatus: "queued",
		});
	});
	it("uses the lead organizer's workspace address for replies and the copy", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 0,
			recipientEmail: "contact@example.test",
		});
		const lead = await insertUser(f.t, "lead@uio.example");
		await insertAccount(f.t, lead._id, "lead@ifinavet.no");
		await insertOrganizer(f.t, f.eventId, lead._id);
		const sendEmail = vi.spyOn(trackedEmail, "sendEmail");
		vi.stubEnv("APP_ENV", "test");
		trackedEmail.config.apiKey = "re_test";

		await f.t.action(jobs.mail.sendReportEmail, { reportId });

		const [, sent] = sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions];
		expect(sent).toMatchObject({
			to: "contact@example.test",
			replyTo: ["lead@ifinavet.no"],
			bcc: ["lead@ifinavet.no"],
		});
		expect(sent.html).toContain("mailto:lead@ifinavet.no");
		expect(sent.html).not.toContain("lead@uio.example");
	});
	it("queues a real provider message and handles repeated/out-of-order delivery callbacks", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 0,
			recipientEmail: "contact@example.test",
		});
		const lead = await insertUser(f.t, "lead@example.test", {
			firstName: "Ola",
			lastName: "Nordmann",
		});
		await f.t.run((ctx) =>
			ctx.db.insert("eventOrganizers", {
				eventId: f.eventId,
				userId: lead._id,
				role: "hovedansvarlig",
			}),
		);
		const sendEmail = vi.spyOn(trackedEmail, "sendEmail");
		vi.stubEnv("APP_ENV", "test");
		trackedEmail.config.apiKey = "re_test";
		await f.t.action(jobs.mail.sendReportEmail, { reportId });
		const report = await f.t.run((ctx) => ctx.db.get(reportId));
		const emailId = report?.emailId as EmailId;
		const sent = (sendEmail.mock.calls[0] as unknown as [unknown, SendEmailOptions])[1];
		expect(sent.replyTo).toEqual(["lead@example.test"]);
		expect(sent.to).toBe("contact@example.test");
		expect(sent.bcc).toEqual(["lead@example.test"]);
		expect(sent.html).toContain("Ola Nordmann");
		expect(sent.html).toContain("mailto:lead@example.test");
		expect(await f.t.run((ctx) => trackedEmail.status(ctx, emailId))).toMatchObject({
			status: "waiting",
		});
		const [logged] = await listAll(f.t, "emails");
		expect(logged).toMatchObject({
			to: ["contact@example.test"],
			bcc: ["lead@example.test"],
			providerId: emailId,
			status: "queued",
			audience: "internals",
			text: expect.stringContaining("(personlig lenke)"),
		});
		expect(logged?.text).not.toContain("token=");
		expect((await listAll(f.t, "emailRecipients"))[0]?.companyId).toBe(f.companyId);
		expect(await f.t.run((ctx) => ctx.db.query("feedbackReportLocalEmails").collect())).toEqual([]);
		for (const type of [
			"email.sent",
			"email.delivered",
			"email.bounced",
			"email.delivered",
			"email.complained",
			"email.failed",
		] as const) {
			const event = {
				type,
				created_at: new Date().toISOString(),
				data: {
					email_id: emailId,
					created_at: new Date().toISOString(),
					from: "info@ifinavet.no",
					to: ["contact@example.test"],
					subject: "Report",
					...(type === "email.bounced"
						? { bounce: { message: "Undeliverable", subType: "General", type: "Permanent" } }
						: {}),
					...(type === "email.failed" ? { failed: { reason: "failed" } } : {}),
				},
			} as EmailEvent;
			await f.t.mutation(internal.feedback.delivery.messages.onEmailEvent, { id: emailId, event });
		}
		expect(await f.t.run((ctx) => ctx.db.get(reportId))).toMatchObject({
			deliveryStatus: "failed",
		});
		await f.client.mutation(reports.mutations.revoke, { reportId, revision: 1 });
		await f.t.mutation(internal.feedback.delivery.messages.onEmailEvent, {
			id: emailId,
			event: {
				type: "email.sent",
				created_at: new Date().toISOString(),
				data: {
					email_id: emailId,
					created_at: new Date().toISOString(),
					from: "info@ifinavet.no",
					to: [],
					subject: "Report",
				},
			},
		});
		expect(await f.t.run((ctx) => ctx.db.get(reportId))).toMatchObject({ status: "revoked" });
	});
	it("does not queue after expiry", async () => {
		const f = await createReportFixture();
		const reportId = await f.prepare();
		await f.client.mutation(reports.mutations.approve, {
			reportId,
			revision: 0,
			recipientEmail: "contact@example.test",
		});
		vi.setSystemTime(now + 86400000);
		await f.t.mutation(jobs.messages.enqueue, { reportId, token, url: "", html: "" });
		expect(await f.t.run((ctx) => ctx.db.query("feedbackReportLocalEmails").collect())).toEqual([]);
	});
});

it("restarts the archive safety week only after a failed report retry is actually sent", async () => {
	const f = await createReportFixture();
	const reportId = await f.prepare();
	await f.t.run((ctx) =>
		ctx.db.patch(reportId, {
			status: "approved",
			deliveryStatus: "queued",
			emailId: "first",
			retentionAt: now + 365 * 86400000,
			revision: 1,
		}),
	);
	const recordDeliveryEvent = async (id: string, type: "email.sent" | "email.bounced") =>
		f.t.mutation(internal.feedback.delivery.messages.onEmailEvent, {
			id: id as EmailId,
			event: {
				type,
				created_at: new Date().toISOString(),
				data: {
					email_id: id,
					created_at: new Date().toISOString(),
					from: "info@ifinavet.no",
					to: ["contact@example.test"],
					subject: "Report",
					...(type === "email.bounced"
						? { bounce: { message: "Undeliverable", subType: "General", type: "Permanent" } }
						: {}),
				},
			} as EmailEvent,
		});
	const findCompletionTime = () =>
		f.t.run(async (ctx) => {
			const event = await ctx.db.get(f.eventId);
			if (!event) throw new Error("Missing event");
			return findFollowUpEnd(ctx, event);
		});
	vi.setSystemTime(now + 3600000);
	await recordDeliveryEvent("first", "email.sent");
	expect(await findCompletionTime()).toBe(now + 3600000);
	vi.setSystemTime(now + 86400000);
	await recordDeliveryEvent("first", "email.bounced");
	expect(await findCompletionTime()).toBeNull();
	vi.setSystemTime(now + 8 * 86400000);
	await f.client.mutation(reports.mutations.retryDelivery, { reportId, revision: 1 });
	expect(await findCompletionTime()).toBeNull();
	await f.t.run((ctx) => ctx.db.patch(reportId, { deliveryStatus: "queued", emailId: "second" }));
	await recordDeliveryEvent("first", "email.sent");
	expect(await findCompletionTime()).toBeNull();
	vi.setSystemTime(now + 9 * 86400000);
	await recordDeliveryEvent("second", "email.sent");
	expect(await findCompletionTime()).toBe(now + 9 * 86400000);
});
