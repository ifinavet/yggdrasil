import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { deleteUnreferencedLogo } from "../../companies/logos";
import { purge, withDeleted } from "../../deletions/database";
import { refreshEventStats } from "../../engagement/stats";
import { findCampaignReport } from "../../feedback/reports/helpers";
import { internalMutation, type MutationCtx, mutation } from "../../functions";
import { type ArchiveKind, buildCompanyKey, queryArchivedCompanies } from "./helper";

const CAMPAIGN_BATCH = 5;
const ROW_BATCH = 25;

const hasRows = (rows: readonly (object | null)[]) => rows.some((row) => row !== null);

async function removeCampaign(ctx: MutationCtx, campaign: Doc<"feedbackCampaigns">) {
	const report = await findCampaignReport(ctx, campaign._id);
	if (report) {
		const answers = await ctx.db
			.query("feedbackReportAnswers")
			.withIndex("by_reportId", (q) => q.eq("reportId", report._id))
			.collect();
		for (const answer of answers) await ctx.db.delete(answer._id);
		await ctx.db.delete(report._id);
	}
	const responses = await ctx.db
		.query("formResponses")
		.withIndex("by_campaignId", (q) => q.eq("campaignId", campaign._id))
		.collect();
	for (const response of responses) await ctx.db.delete(response._id);
	await ctx.db.delete(campaign._id);
}

async function isEventInUse(ctx: MutationCtx, { _id: eventId }: Doc<"events">) {
	const db = withDeleted(ctx);
	return hasRows(
		await Promise.all([
			db
				.query("registrations")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.first(),
			db
				.query("eventOrganizers")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.first(),
		]),
	);
}

async function removeEvent(ctx: MutationCtx, event: Doc<"events">) {
	if (event.deletedAt === undefined && (await isEventInUse(ctx, event))) {
		await ctx.db.patch(event._id, {
			importKey: undefined,
			importedOrganizers: undefined,
			product: undefined,
			productGuessed: undefined,
		});
		return;
	}
	await purge(ctx, event._id);
	await refreshEventStats(ctx, event._id);
}

async function isCompanyInUse(ctx: MutationCtx, { _id: companyId, orgNumber }: Doc<"companies">) {
	const db = withDeleted(ctx);
	return hasRows(
		await Promise.all([
			db
				.query("events")
				.withIndex("by_hostingCompany_and_eventStart", (q) => q.eq("hostingCompany", companyId))
				.first(),
			db
				.query("jobListings")
				.withIndex("by_company", (q) => q.eq("company", companyId))
				.first(),
			db
				.query("jobListingOrders")
				.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
				.first(),
			db
				.query("companyApplications")
				.withIndex("by_orgNumber", (q) => q.eq("orgNumber", String(orgNumber)))
				.filter((q) => q.eq(q.field("companyId"), companyId))
				.first(),
			db
				.query("companyContacts")
				.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
				.first(),
			db
				.query("billingAddresses")
				.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
				.first(),
		]),
	);
}

async function findNextKey(
	ctx: MutationCtx,
	{ _id: companyId, orgNumber }: Doc<"companies">,
	kind: ArchiveKind,
) {
	const db = withDeleted(ctx);
	const oppositeKind = kind === "listings" ? "events" : "listings";
	const row =
		oppositeKind === "events"
			? await db
					.query("events")
					.withIndex("by_hostingCompany_and_eventStart", (q) => q.eq("hostingCompany", companyId))
					.filter((q) => q.neq(q.field("importKey"), undefined))
					.first()
			: await db
					.query("jobListings")
					.withIndex("by_company", (q) => q.eq("company", companyId))
					.filter((q) => q.neq(q.field("importKey"), undefined))
					.first();
	return row ? buildCompanyKey(oppositeKind, orgNumber) : undefined;
}

async function removeCompany(ctx: MutationCtx, company: Doc<"companies">, kind: ArchiveKind) {
	if (company.deletedAt === undefined && (await isCompanyInUse(ctx, company))) {
		await ctx.db.patch(company._id, { importKey: await findNextKey(ctx, company, kind) });
		return;
	}
	const logo = await ctx.db.get(company.logo);
	await purge(ctx, company._id);
	if (!logo) return;
	await ctx.db.delete(logo._id);
	await deleteUnreferencedLogo(ctx, logo.image);
}

async function removeSemester(ctx: MutationCtx, semester: Doc<"semesters">) {
	const event = await withDeleted(ctx)
		.query("events")
		.withIndex("by_semesterId_and_eventStart", (q) => q.eq("semesterId", semester._id))
		.first();
	if (event && semester.deletedAt === undefined)
		await ctx.db.patch(semester._id, { importKey: undefined });
	else await purge(ctx, semester._id);
}

async function removeCompanies(ctx: MutationCtx, kind: ArchiveKind) {
	const companies = await queryArchivedCompanies(ctx, kind).take(ROW_BATCH);
	for (const company of companies) await removeCompany(ctx, company, kind);
	return companies.length > 0;
}

async function removeNextRows(ctx: MutationCtx) {
	const db = withDeleted(ctx);
	const campaigns = await db
		.query("feedbackCampaigns")
		.withIndex("by_importKey", (q) => q.gt("importKey", ""))
		.take(CAMPAIGN_BATCH);
	for (const campaign of campaigns) await removeCampaign(ctx, campaign);
	if (campaigns.length > 0) return true;
	const events = await db
		.query("events")
		.withIndex("by_importKey", (q) => q.gt("importKey", ""))
		.take(ROW_BATCH);
	for (const event of events) await removeEvent(ctx, event);
	if (events.length > 0) return true;
	if (await removeCompanies(ctx, "events")) return true;
	const semesters = await db
		.query("semesters")
		.withIndex("by_importKey", (q) => q.gt("importKey", ""))
		.take(ROW_BATCH);
	for (const semester of semesters) await removeSemester(ctx, semester);
	return semesters.length > 0;
}

export const removeBatch = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		if (await removeNextRows(ctx))
			await ctx.scheduler.runAfter(0, internal.events.archive.remove.removeBatch, {});
		return null;
	},
});

export const removeArchive = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		await ctx.scheduler.runAfter(0, internal.events.archive.remove.removeBatch, {});
		return null;
	},
});

async function removeNextListings(ctx: MutationCtx) {
	const listings = await withDeleted(ctx)
		.query("jobListings")
		.withIndex("by_importKey", (q) => q.gt("importKey", ""))
		.take(ROW_BATCH);
	for (const listing of listings) await purge(ctx, listing._id);
	return listings.length > 0 || (await removeCompanies(ctx, "listings"));
}

export const removeListingBatch = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		if (await removeNextListings(ctx))
			await ctx.scheduler.runAfter(0, internal.events.archive.remove.removeListingBatch, {});
		return null;
	},
});

export const removeListings = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		await ctx.scheduler.runAfter(0, internal.events.archive.remove.removeListingBatch, {});
		return null;
	},
});
