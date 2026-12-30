import { defaultFeedbackFields } from "@workspace/shared/feedback";
import { v } from "convex/values";
import { getAll } from "convex-helpers/server/relationships";
import type { Id } from "../_generated/dataModel";
import { withDeleted } from "../deletions/database";
import { requireReportAccess } from "../feedback/reports/access";
import { internalQuery, type QueryCtx } from "../functions";
import { hashSha256 } from "../lib/tokens";
import { createAnonymizer, MIN_GROUP_FOR_ANONYMITY } from "./anonymity";

const MAX_STORED_ANSWERS = 1000;
const MAX_ANSWER_LENGTH = 300;
const WRITTEN_KEYS = new Set(
	defaultFeedbackFields.filter(({ type }) => type === "text").map(({ key }) => key),
);

async function loadFullNames(ctx: QueryCtx, eventId: Id<"events">) {
	const db = withDeleted(ctx);
	const event = await db.get(eventId);
	const [registrations, registrationLog, organizers, internals, applications, contacts] =
		await Promise.all([
			db
				.query("registrations")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.collect(),
			db
				.query("registrationLog")
				.withIndex("by_eventId_and_at", (q) => q.eq("eventId", eventId))
				.collect(),
			db
				.query("eventOrganizers")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.collect(),
			db.query("internals").collect(),
			db
				.query("companyApplications")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.collect(),
			event
				? db
						.query("companyContacts")
						.withIndex("by_companyId", (q) => q.eq("companyId", event.hostingCompany))
						.collect()
				: [],
		]);
	const userIds = new Set(
		[registrations, registrationLog, organizers, internals].flat().map(({ userId }) => userId),
	);
	const users = await getAll(db, [...userIds]);
	return [
		...contacts.map(({ name }) => name),
		...applications.map(({ contact }) => contact.name),
		...users.flatMap((user) =>
			user && !user.deleted ? [`${user.firstName} ${user.lastName}`] : [],
		),
	];
}

async function shuffleAnswers<Answer extends Readonly<{ _id: Id<"feedbackReportAnswers"> }>>(
	answers: readonly Answer[],
) {
	const hashed = await Promise.all(
		answers.map(async (answer) => ({ answer, hash: await hashSha256(answer._id) })),
	);
	hashed.sort((a, b) => a.hash.localeCompare(b.hash));
	return hashed.map(({ answer }) => answer);
}

const shortenAnswer = (text: string) =>
	text.length > MAX_ANSWER_LENGTH ? `${text.slice(0, MAX_ANSWER_LENGTH)}…` : text;

export const list = internalQuery({
	args: { reportId: v.id("feedbackReports"), limit: v.number() },
	returns: v.union(
		v.string(),
		v.array(
			v.object({
				question: v.string(),
				answers: v.array(v.string()),
				leftOut: v.optional(v.union(v.number(), v.literal("ukjent"))),
			}),
		),
	),
	handler: async (ctx, { reportId, limit }) => {
		await requireReportAccess(ctx);
		const report = await ctx.db.get(reportId);
		if (!report || Date.now() >= report.retentionAt) return "slettet, lagringstiden er ute";
		if (report.status !== "approved") return "utelatt, rapporten er ikke godkjent i Bifrost";
		if (report.totalResponses < MIN_GROUP_FOR_ANONYMITY)
			return `utelatt, under ${MIN_GROUP_FOR_ANONYMITY} svar`;
		const [fullNames, storedAnswers] = await Promise.all([
			loadFullNames(ctx, report.eventId),
			ctx.db
				.query("feedbackReportAnswers")
				.withIndex("by_reportId_and_visible", (q) => q.eq("reportId", reportId).eq("visible", true))
				.take(MAX_STORED_ANSWERS + 1),
		]);
		const anonymize = createAnonymizer(fullNames);
		const hasUnreadAnswers = storedAnswers.length > MAX_STORED_ANSWERS;
		const shuffledAnswers = await shuffleAnswers(storedAnswers.slice(0, MAX_STORED_ANSWERS));
		return report.questions
			.filter(({ key }) => WRITTEN_KEYS.has(key))
			.map(({ key, label }) => {
				const answers = shuffledAnswers.filter(({ fieldKey }) => fieldKey === key);
				const leftOut = hasUnreadAnswers
					? ("ukjent" as const)
					: Math.max(answers.length - limit, 0);
				return {
					question: label,
					answers: answers.slice(0, limit).map(({ text }) => shortenAnswer(anonymize(text))),
					leftOut: leftOut || undefined,
				};
			})
			.filter(({ answers }) => answers.length > 0);
	},
});
