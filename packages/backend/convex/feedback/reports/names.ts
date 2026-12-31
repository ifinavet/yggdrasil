import type { ReportQuestion } from "@workspace/shared/feedback/report";
import { v } from "convex/values";
import { getAll } from "convex-helpers/server/relationships";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	createAnonymizer,
	createFullNameRemover,
	createNameRemover,
} from "../../assistant/anonymity";
import { withDeleted } from "../../deletions/database";
import { listImportedEvents } from "../../events/archive/helper";
import { internalMutation, type MutationCtx, type QueryCtx } from "../../functions";
import { formatFullName } from "../../users/names";
import { findCampaignReport } from "./helpers";

const CAMPAIGN_BATCH = 5;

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
	const importedOrganizers = event?.importedOrganizers ?? [];
	const userIds = new Set(
		[registrations, registrationLog, organizers, importedOrganizers, internals]
			.flat()
			.map(({ userId }) => userId),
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
	const anonymizeValue = (value: unknown) =>
		typeof value === "string" && !choices.has(value) ? anonymize(value) : value;
	return Object.fromEntries(
		Object.entries(answers).map(([key, value]) => [
			key,
			Array.isArray(value) ? value.map(anonymizeValue) : anonymizeValue(value),
		]),
	);
}

async function listUserEvents(ctx: MutationCtx, userId: Id<"users">) {
	const db = withDeleted(ctx);
	const rows = await Promise.all([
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
	const importedEvents = (await listImportedEvents(ctx)).filter(({ importedOrganizers }) =>
		importedOrganizers?.some((organizer) => organizer.userId === userId),
	);
	return [
		...new Set([
			...rows.flat().map(({ eventId }) => eventId),
			...importedEvents.map(({ _id }) => _id),
		]),
	];
}

export async function removeNameFromFeedback(ctx: MutationCtx, user: Doc<"users">) {
	if (!(await ctx.db.query("feedbackCampaigns").first())) return;
	await ctx.scheduler.runAfter(0, internal.feedback.reports.names.removeNameBatch, {
		fullName: formatFullName(user),
		eventIds: await listUserEvents(ctx, user._id),
		cursor: null,
	});
}

async function removeNameFromCampaign(
	ctx: MutationCtx,
	campaignId: Id<"feedbackCampaigns">,
	removeName: (text: string) => string,
) {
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
		const anonymizedText = removeName(text);
		if (anonymizedText !== text) await ctx.db.patch(_id, { text: anonymizedText });
	}
	for (const { _id, data } of responses) {
		const anonymizedData = anonymizeAnswers(data, report?.questions ?? [], removeName);
		if (JSON.stringify(anonymizedData) !== JSON.stringify(data))
			await ctx.db.patch(_id, { data: anonymizedData });
	}
}

export const removeNameBatch = internalMutation({
	args: {
		fullName: v.string(),
		eventIds: v.array(v.id("events")),
		cursor: v.union(v.string(), v.null()),
	},
	returns: v.null(),
	handler: async (ctx, { fullName, eventIds, cursor }) => {
		const removeFullName = createFullNameRemover(fullName);
		const removeNameWords = createNameRemover([fullName]);
		const campaigns = await ctx.db
			.query("feedbackCampaigns")
			.paginate({ cursor, numItems: CAMPAIGN_BATCH });
		for (const { _id, eventId } of campaigns.page)
			await removeNameFromCampaign(
				ctx,
				_id,
				eventIds.includes(eventId) ? removeNameWords : removeFullName,
			);
		if (!campaigns.isDone)
			await ctx.scheduler.runAfter(0, internal.feedback.reports.names.removeNameBatch, {
				fullName,
				eventIds,
				cursor: campaigns.continueCursor,
			});
		return null;
	},
});
