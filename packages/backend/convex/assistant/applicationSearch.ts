import {
	DECLINE_REASON_LABELS,
	ESCAPE_LABELS,
	FOOD_PURCHASER_LABELS,
	formatStudentRange,
	isActiveStatus,
	REJECTION_REASON_LABELS,
	STATUS_LABELS,
	VENUE_LABELS,
} from "@workspace/shared/semester/labels";
import { matchesSearch } from "@workspace/shared/utils";
import { v } from "convex/values";
import { pick } from "convex-helpers";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { resolveBilling } from "../companies/billingAddresses";
import { activityLabels, formatActivityDetail } from "../companies/history";
import { internalQuery, type QueryCtx } from "../functions";
import {
	buildTeamFields,
	findApplicationFoodItem,
	findCompanyComment,
	findCompanyProfile,
	listApplicationsInSemester,
	loadApplicationHistory,
	loadNavetTeam,
} from "../semesterPlanning/applications/helper";
import { findLatestOffer } from "../semesterPlanning/offers/helper";
import { isUnsettledApplicationStatus } from "../semesterPlanning/rules";
import { canPlanSemesters } from "./actions/semesterTargets";

const MAX_FULL_APPLICATIONS = 5;
const MAX_ACTIVITIES = 30;

type Application = Doc<"companyApplications">;

async function describePlanRow(ctx: QueryCtx, application: Application) {
	const { registry, status, assignedDate, productId, maxStudents } = application;
	const { responsibleName, orgResponsibleName, helpers } = buildTeamFields(
		await loadNavetTeam(ctx, application),
	);
	return {
		company: registry.name,
		status: STATUS_LABELS[status],
		date: isActiveStatus(status) ? assignedDate : undefined,
		product: (await ctx.db.get(productId))?.name,
		maxStudents,
		responsible: responsibleName,
		orgResponsible: orgResponsibleName,
		helpers: helpers.length > 0 ? helpers.map(({ name }) => name) : undefined,
	};
}

async function describeOffer(ctx: QueryCtx, { _id }: Application) {
	const offer = await findLatestOffer(ctx, _id);
	if (!offer || offer.status === "superseded") return undefined;
	return {
		...pick(offer, ["date", "sentAt", "respondedAt", "requestedDates"]),
		declineReason: offer.declineReason && DECLINE_REASON_LABELS[offer.declineReason],
	};
}

async function describeForPlanner(ctx: QueryCtx, application: Application) {
	const { status, minStudents, maxStudents, contact, availableDates, rejectionReason } =
		application;
	return {
		...(await describePlanRow(ctx, application)),
		maxStudents: undefined,
		students: formatStudentRange(minStudents, maxStudents),
		contact: pick(contact, ["name", "email"]),
		submittedAt: application.submittedAt ?? application._creationTime,
		availableDates: isUnsettledApplicationStatus(status) ? availableDates : undefined,
		datePreferences: application.datePreferences,
		offer: await describeOffer(ctx, application),
		companyComment: await findCompanyComment(ctx, application._id),
		rejectionReason:
			status === "rejected" && rejectionReason
				? REJECTION_REASON_LABELS[rejectionReason]
				: undefined,
	};
}

async function describeInFull(ctx: QueryCtx, application: Application, isChannel: boolean) {
	const { registry, eventId, billing, foodAndDrinks } = application;
	const foodItemId = await findApplicationFoodItem(ctx, application);
	const event = eventId ? await ctx.db.get(eventId) : null;
	const { activity } = await loadApplicationHistory(ctx, application._id);
	return {
		...(await describeForPlanner(ctx, application)),
		...pick(application, [
			"orgNumber",
			"description",
			"additionalInfo",
			"availableDates",
			"targetDegrees",
			"targetStudyPrograms",
			"productPriceOre",
			"room",
		]),
		industry: registry.industry?.description,
		employeeCount: registry.employeeCount,
		venue: VENUE_LABELS[application.venue],
		wantsToUseEscape: ESCAPE_LABELS[application.wantsToUseEscape],
		foodAndDrinks,
		foodPurchasedBy: foodAndDrinks ? FOOD_PURCHASER_LABELS[application.foodPurchasedBy] : undefined,
		foodItem: foodItemId && (await ctx.db.get(foodItemId))?.name,
		event: event ? pick(event, ["title", "eventStart", "published"]) : undefined,
		history: activity.slice(-MAX_ACTIVITIES).map((entry) => ({
			at: entry._creationTime,
			label: activityLabels[entry.type],
			detail: formatActivityDetail(entry),
			comment: entry.comment,
		})),
		...(!isChannel && {
			contact: application.contact,
			billing: { ...(await resolveBilling(ctx, billing)), ehfInvoice: billing.ehfInvoice },
			internalNotes: application.internalNotes,
		}),
	};
}

async function matchesCompany(ctx: QueryCtx, application: Application, company: string) {
	const profile = await findCompanyProfile(ctx, application);
	const names = [application.registry.name, profile?.name, application.newCompany?.displayName];
	return matchesSearch(
		names.filter((name) => name !== undefined),
		company,
	);
}

async function listVisibleApplications(ctx: QueryCtx, semesterId: Id<"semesters">) {
	const { _id: userId } = await requireRole(ctx, internalRoles);
	const canPlan = await canPlanSemesters(ctx, userId);
	const applications = await listApplicationsInSemester(ctx, semesterId);
	return {
		canPlan,
		applications: applications
			.filter(({ status }) => canPlan || isActiveStatus(status))
			.sort((a, b) => a._creationTime - b._creationTime),
	};
}

export const list = internalQuery({
	args: { semesterId: v.id("semesters") },
	handler: async (ctx, { semesterId }) => {
		const { canPlan, applications } = await listVisibleApplications(ctx, semesterId);
		const describe = canPlan ? describeForPlanner : describePlanRow;
		return {
			canPlan,
			applications: await Promise.all(
				applications.map((application) => describe(ctx, application)),
			),
		};
	},
});

export const search = internalQuery({
	args: { semesterId: v.id("semesters"), company: v.string(), isChannel: v.boolean() },
	handler: async (ctx, { semesterId, company, isChannel }) => {
		const { canPlan, applications } = await listVisibleApplications(ctx, semesterId);
		const isMatch = await Promise.all(
			applications.map((application) => matchesCompany(ctx, application, company)),
		);
		const matches = applications.filter((_, index) => isMatch[index]);
		return {
			canPlan,
			total: matches.length,
			applications: await Promise.all(
				matches.slice(0, MAX_FULL_APPLICATIONS).map(async (application) => ({
					applicationId: application._id,
					details: canPlan
						? await describeInFull(ctx, application, isChannel)
						: await describePlanRow(ctx, application),
				})),
			),
		};
	},
});
