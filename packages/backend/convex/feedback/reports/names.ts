import type { ReportQuestion } from "@workspace/shared/feedback/report";
import { v } from "convex/values";
import { getAll } from "convex-helpers/server/relationships";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { createAnonymizer } from "../../assistant/anonymity";
import { withDeleted } from "../../deletions/database";
import { internalMutation, type MutationCtx, type QueryCtx } from "../../functions";
import { formatFullName } from "../../users/names";
import { findCampaignReport } from "./helpers";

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
		...users.flatMap((user) => (user && !user.deleted ? [formatFullName(user)] : [])),
	];
}

export async function createEventAnonymizer(ctx: QueryCtx, eventId: Id<"events">) {
	return createAnonymizer(await loadFullNames(ctx, eventId));
}

export function anonymizeAnswers(
	answers: Doc<"formResponses">["data"],
	questions: readonly ReportQuestion[],
	anonymize: (text: string) => string,
) {
	const choices = new Set(
		questions.flatMap(({ buckets }) => buckets.map(({ value }) => value).filter(Boolean)),
	);
	const cleanValue = (value: unknown) =>
		typeof value === "string" && !choices.has(value) ? anonymize(value) : value;
	return Object.fromEntries(
		Object.entries(answers).map(([key, value]) => [
			key,
			Array.isArray(value) ? value.map(cleanValue) : cleanValue(value),
		]),
	);
}

function createNameRemover(fullName: string) {
	const removeName = createAnonymizer([fullName]);
	const removeContacts = createAnonymizer([]);
	return (text: string) => {
		const cleanText = removeName(text);
		return cleanText === removeContacts(text) ? text : cleanText;
	};
}

async function listNamedCampaigns(ctx: MutationCtx, userId: Id<"users">) {
	const db = withDeleted(ctx);
	const membership = await db
		.query("internals")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
	if (membership) return ctx.db.query("feedbackCampaigns").collect();
	const [registrations, registrationLog, organizers] = await Promise.all([
		db
			.query("registrations")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect(),
		db
			.query("registrationLog")
			.withIndex("by_userId_and_at", (q) => q.eq("userId", userId))
			.collect(),
		db
			.query("eventOrganizers")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.collect(),
	]);
	const eventIds = new Set(
		[registrations, registrationLog, organizers].flat().map(({ eventId }) => eventId),
	);
	const campaigns = await Promise.all(
		[...eventIds].map((eventId) =>
			ctx.db
				.query("feedbackCampaigns")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.collect(),
		),
	);
	return campaigns.flat();
}

export async function removeNameFromFeedback(ctx: MutationCtx, user: Doc<"users">) {
	const fullName = formatFullName(user);
	for (const { _id: campaignId } of await listNamedCampaigns(ctx, user._id))
		await ctx.scheduler.runAfter(0, internal.feedback.reports.names.removeName, {
			campaignId,
			fullName,
		});
}

export const removeName = internalMutation({
	args: { campaignId: v.id("feedbackCampaigns"), fullName: v.string() },
	returns: v.null(),
	handler: async (ctx, { campaignId, fullName }) => {
		const anonymize = createNameRemover(fullName);
		const report = await findCampaignReport(ctx, campaignId);
		const [answers, responses] = await Promise.all([
			report
				? ctx.db
						.query("feedbackReportAnswers")
						.withIndex("by_reportId", (q) => q.eq("reportId", report._id))
						.collect()
				: [],
			ctx.db
				.query("formResponses")
				.withIndex("by_campaignId", (q) => q.eq("campaignId", campaignId))
				.collect(),
		]);
		for (const { _id, text } of answers) {
			const cleanText = anonymize(text);
			if (cleanText !== text) await ctx.db.patch(_id, { text: cleanText });
		}
		for (const { _id, data } of responses) {
			const cleanData = anonymizeAnswers(data, report?.questions ?? [], anonymize);
			if (JSON.stringify(cleanData) !== JSON.stringify(data))
				await ctx.db.patch(_id, { data: cleanData });
		}
		return null;
	},
});
