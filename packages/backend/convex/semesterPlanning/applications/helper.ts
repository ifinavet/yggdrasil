import { invoiceBilling, isCompleteBilling } from "@workspace/shared/semester/billing";
import { MAX_HELPERS } from "@workspace/shared/semester/limits";
import { toCompanyProfileOrgNumber } from "@workspace/shared/semester/org-number";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { internalRoles, userHasRole } from "../../auth/accessRights";
import { companyByOrgNumber } from "../../companies/helper";
import type { MutationCtx, QueryCtx } from "../../functions";
import { fullName } from "../../users/names";
import { applicationStatus } from "../schema";

export async function requireApplication(
	ctx: QueryCtx | MutationCtx,
	applicationId: Id<"companyApplications">,
): Promise<Doc<"companyApplications">> {
	const application = await ctx.db.get(applicationId);
	if (!application) throw new ConvexError("Søknaden ble ikke funnet.");
	return application;
}

export async function listApplicationsInSemester(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
): Promise<Doc<"companyApplications">[]> {
	return await ctx.db
		.query("companyApplications")
		.withIndex("by_semesterId_and_status", (q) => q.eq("semesterId", semesterId))
		.collect();
}

export const planRowValidator = v.object({
	_id: v.id("companyApplications"),
	status: applicationStatus,
	assignedDate: v.optional(v.string()),
	companyName: v.string(),
	logoUrl: v.optional(v.string()),
	productId: v.id("products"),
	maxStudents: v.number(),
	responsibleUserId: v.optional(v.id("users")),
	responsibleName: v.optional(v.string()),
	orgResponsibleName: v.optional(v.string()),
	helpers: v.array(v.object({ userId: v.id("users"), name: v.string() })),
	eventId: v.optional(v.id("events")),
});

export type PlanRow = Infer<typeof planRowValidator>;

export type NavetTeam = {
	responsible: Doc<"users"> | null;
	org: Doc<"users"> | null;
	helpers: Doc<"users">[];
};

async function loadUsers(ctx: QueryCtx, ids: Id<"users">[]): Promise<Doc<"users">[]> {
	return (await Promise.all(ids.map((id) => ctx.db.get(id)))).filter(
		(user): user is Doc<"users"> => user !== null,
	);
}

export type TeamIds = {
	responsibleUserId?: Id<"users">;
	orgResponsibleUserId?: Id<"users">;
	helperUserIds: Id<"users">[];
};

type Organizer = Pick<Doc<"eventOrganizers">, "userId" | "role">;

export function teamOfOrganizers(
	organizers: readonly Organizer[],
	preferred?: Id<"users">,
): TeamIds {
	const leads = organizers.filter((o) => o.role === "hovedansvarlig").map((o) => o.userId);
	const responsibleUserId = preferred && leads.includes(preferred) ? preferred : leads[0];
	const orgResponsibleUserId = organizers.find((o) => o.role === "organsvarlig")?.userId;
	return {
		...(responsibleUserId ? { responsibleUserId } : {}),
		...(orgResponsibleUserId ? { orgResponsibleUserId } : {}),
		helperUserIds: organizers.filter((o) => o.role === "medhjelper").map((o) => o.userId),
	};
}

export function organizersForTeam(
	organizers: readonly Organizer[],
	current: TeamIds,
	next: TeamIds,
): Organizer[] {
	const team = new Set([next.responsibleUserId, next.orgResponsibleUserId, ...next.helperUserIds]);
	const otherLeads = organizers.filter(
		(o) =>
			o.role === "hovedansvarlig" && o.userId !== current.responsibleUserId && !team.has(o.userId),
	);
	const otherOrgs = organizers.filter(
		(o) =>
			o.role === "organsvarlig" && o.userId !== current.orgResponsibleUserId && !team.has(o.userId),
	);
	return [
		...(next.responsibleUserId
			? [{ userId: next.responsibleUserId, role: "hovedansvarlig" as const }]
			: []),
		...otherLeads.map(({ userId }) => ({ userId, role: "hovedansvarlig" as const })),
		...(next.orgResponsibleUserId
			? [{ userId: next.orgResponsibleUserId, role: "organsvarlig" as const }]
			: []),
		...otherOrgs.map(({ userId }) => ({ userId, role: "organsvarlig" as const })),
		...next.helperUserIds.map((userId) => ({ userId, role: "medhjelper" as const })),
	];
}

export async function listEventOrganizers(
	ctx: QueryCtx,
	eventId: Id<"events">,
): Promise<Doc<"eventOrganizers">[]> {
	return ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.collect();
}

async function loadTeam(ctx: QueryCtx, team: TeamIds): Promise<NavetTeam> {
	return {
		responsible: team.responsibleUserId ? await ctx.db.get(team.responsibleUserId) : null,
		org: team.orgResponsibleUserId ? await ctx.db.get(team.orgResponsibleUserId) : null,
		helpers: await loadUsers(ctx, team.helperUserIds),
	};
}

export async function loadEventTeam(
	ctx: QueryCtx,
	eventId: Id<"events">,
	preferred?: Id<"users">,
): Promise<NavetTeam> {
	return loadTeam(ctx, teamOfOrganizers(await listEventOrganizers(ctx, eventId), preferred));
}

export async function applicationTeam(
	ctx: QueryCtx,
	application: Doc<"companyApplications">,
): Promise<TeamIds> {
	if (application.eventId && (await ctx.db.get(application.eventId))) {
		return teamOfOrganizers(
			await listEventOrganizers(ctx, application.eventId),
			application.responsibleUserId,
		);
	}
	return {
		...(application.responsibleUserId ? { responsibleUserId: application.responsibleUserId } : {}),
		...(application.orgResponsibleUserId
			? { orgResponsibleUserId: application.orgResponsibleUserId }
			: {}),
		helperUserIds: application.helperUserIds ?? [],
	};
}

export async function applicationFoodItem(
	ctx: QueryCtx,
	{ eventId, foodItem }: Doc<"companyApplications">,
): Promise<Id<"foodItems"> | undefined> {
	const event = eventId ? await ctx.db.get(eventId) : null;
	return event?.foodItem ?? foodItem;
}

export async function loadNavetTeam(
	ctx: QueryCtx,
	application: Doc<"companyApplications">,
): Promise<NavetTeam> {
	return loadTeam(ctx, await applicationTeam(ctx, application));
}

export function toPlanRow(
	application: Doc<"companyApplications">,
	team: NavetTeam,
	logoUrl: string | null,
): PlanRow {
	const { responsible, org, helpers } = team;
	return {
		_id: application._id,
		status: application.status,
		...(application.assignedDate ? { assignedDate: application.assignedDate } : {}),
		companyName: application.registry.name,
		...(logoUrl ? { logoUrl } : {}),
		productId: application.productId,
		maxStudents: application.maxStudents,
		...(responsible
			? { responsibleUserId: responsible._id, responsibleName: fullName(responsible) }
			: {}),
		...(org ? { orgResponsibleName: fullName(org) } : {}),
		helpers: helpers.map((helper) => ({ userId: helper._id, name: fullName(helper) })),
		...(application.eventId ? { eventId: application.eventId } : {}),
	};
}

export async function findCompanyProfile(
	ctx: QueryCtx | MutationCtx,
	{ companyId, orgNumber }: Pick<Doc<"companyApplications">, "companyId" | "orgNumber">,
): Promise<Doc<"companies"> | null> {
	return companyId
		? await ctx.db.get(companyId)
		: await companyByOrgNumber(ctx, toCompanyProfileOrgNumber(orgNumber));
}

export function requireBilling(
	billing: Doc<"companyApplications">["billing"],
	company: Doc<"companies"> | null,
): void {
	if (!invoiceBilling(billing, company?.billing)) {
		throw new ConvexError("Fyll inn fakturainformasjon.");
	}
}

export async function saveCompanyBilling(
	ctx: MutationCtx,
	company: Doc<"companies">,
	billing: Doc<"companyApplications">["billing"],
): Promise<void> {
	if (!isCompleteBilling(billing)) return;
	const { address, email, reference } = billing;
	await ctx.db.patch(company._id, { billing: { address, email, reference } });
}

export async function requireValidHelpers(
	ctx: QueryCtx | MutationCtx,
	helperUserIds: Id<"users">[],
	max: number = MAX_HELPERS,
): Promise<void> {
	if (new Set(helperUserIds).size !== helperUserIds.length) {
		throw new ConvexError("Samme person er valgt som medhjelper to ganger.");
	}
	if (helperUserIds.length > max) {
		throw new ConvexError(`Et arrangement kan ha høyst ${max} medhjelpere.`);
	}
	for (const userId of helperUserIds) {
		if (!(await userHasRole(ctx, userId, internalRoles))) {
			throw new ConvexError("Medhjelperne må være interne medlemmer.");
		}
	}
}
