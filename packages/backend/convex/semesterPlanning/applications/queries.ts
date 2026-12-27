import { v } from "convex/values";
import { internalRoles, requireRole } from "../../auth/accessRights";
import { resolveBilling } from "../../companies/billingAddresses";
import { updateRequestView, viewUpdateRequest } from "../../companies/updateRequests";
import { query } from "../../functions";
import schema from "../../schema";
import { requireSemesterPlanner } from "../access";
import { findLatestOffer } from "../offers/helper";
import { isActiveApplicationStatus } from "../rules";
import { offerStatus } from "../schema";
import {
	applicationFoodItem,
	applicationLogoUrl,
	applicationTeam,
	findCompanyProfile,
	listApplicationsInSemester,
	loadNavetTeam,
	planRowValidator,
	requireApplication,
	toPlanRow,
} from "./helper";

export const getPlan = query({
	args: { semesterId: v.id("semesters") },
	returns: v.array(planRowValidator),
	handler: async (ctx, { semesterId }) => {
		await requireRole(ctx, internalRoles);

		const applications = await listApplicationsInSemester(ctx, semesterId);
		return Promise.all(
			applications
				.filter((application) => isActiveApplicationStatus(application.status))
				.map(async (application) => {
					const company = await findCompanyProfile(ctx, application);
					return toPlanRow(
						application,
						await loadNavetTeam(ctx, application),
						await applicationLogoUrl(ctx, application, company),
					);
				}),
		);
	},
});

export const listForSemester = query({
	args: { semesterId: v.id("semesters") },
	returns: v.array(
		v.object({
			...schema.doc("companyApplications").fields,
			latestOffer: v.union(
				v.null(),
				v.object({
					status: offerStatus,
					respondedAt: v.optional(v.number()),
					requestedDates: v.optional(v.array(v.string())),
				}),
			),
			companyComment: v.union(v.string(), v.null()),
		}),
	),
	handler: async (ctx, { semesterId }) => {
		await requireSemesterPlanner(ctx);

		const applications = await listApplicationsInSemester(ctx, semesterId);
		const rows = await Promise.all(
			applications.map(async (application) => {
				const offer = await findLatestOffer(ctx, application._id);
				let companyComment: string | null = null;
				for await (const row of ctx.db
					.query("companyApplicationActivity")
					.withIndex("by_applicationId", (q) => q.eq("applicationId", application._id))
					.order("desc")) {
					if (row.actor === "company" && row.comment) {
						companyComment = row.comment;
						break;
					}
				}
				return {
					...application,
					latestOffer: offer
						? {
								status: offer.status,
								...(offer.respondedAt ? { respondedAt: offer.respondedAt } : {}),
								...(offer.requestedDates ? { requestedDates: offer.requestedDates } : {}),
							}
						: null,
					companyComment,
				};
			}),
		);
		return rows.sort((a, b) => a._creationTime - b._creationTime);
	},
});

export const get = query({
	args: { applicationId: v.id("companyApplications") },
	returns: v.object({
		application: schema.doc("companyApplications"),
		offers: v.array(schema.doc("companyApplicationOffers")),
		activity: v.array(schema.doc("companyApplicationActivity")),
		companyId: v.union(v.id("companies"), v.null()),
		companyName: v.union(v.string(), v.null()),
		companyUpdate: v.union(v.null(), updateRequestView),
		billing: v.object({
			address: v.optional(v.string()),
			email: v.optional(v.string()),
			reference: v.optional(v.string()),
		}),
		logoUrl: v.union(v.string(), v.null()),
	}),
	handler: async (ctx, { applicationId }) => {
		await requireSemesterPlanner(ctx);

		const application = await requireApplication(ctx, applicationId);
		const offers = await ctx.db
			.query("companyApplicationOffers")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.collect();
		const activity = await ctx.db
			.query("companyApplicationActivity")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.collect();
		const company = await findCompanyProfile(ctx, application);
		const updateRequest = await ctx.db
			.query("companyUpdateRequests")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.first();
		const {
			responsibleUserId: _responsible,
			orgResponsibleUserId: _org,
			helperUserIds: _helpers,
			foodItem: _foodItem,
			...rest
		} = application;
		const team = await applicationTeam(ctx, application);
		const foodItem = await applicationFoodItem(ctx, application);

		return {
			application: {
				...rest,
				...(team.responsibleUserId ? { responsibleUserId: team.responsibleUserId } : {}),
				...(team.orgResponsibleUserId ? { orgResponsibleUserId: team.orgResponsibleUserId } : {}),
				...(team.helperUserIds.length ? { helperUserIds: team.helperUserIds } : {}),
				...(foodItem ? { foodItem } : {}),
			},
			offers,
			activity,
			companyId: company?._id ?? null,
			companyName: company?.name ?? null,
			companyUpdate: await viewUpdateRequest(ctx, updateRequest),
			billing: await resolveBilling(ctx, application.billing),
			logoUrl: await applicationLogoUrl(ctx, application, company),
		};
	},
});
