import { MAX_HELPERS } from "@workspace/shared/semester/limits";
import { toCompanyProfileOrgNumber } from "@workspace/shared/semester/org-number";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { hasUserRole, internalRoles } from "../../auth/accessRights";
import { findCompanyByOrgNumber, resolveLogoUrl } from "../../companies/helper";
import type { MutationCtx, QueryCtx } from "../../functions";
import { formatFullName } from "../../users/names";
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
	orgResponsible: Doc<"users"> | null;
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

export function buildOrganizerTeam(
	organizers: readonly Organizer[],
	preferredResponsibleId?: Id<"users">,
): TeamIds {
	const responsibleIds = organizers.filter((o) => o.role === "hovedansvarlig").map((o) => o.userId);
	const responsibleUserId =
		preferredResponsibleId && responsibleIds.includes(preferredResponsibleId)
			? preferredResponsibleId
			: responsibleIds[0];
	const orgResponsibleUserId = organizers.find((o) => o.role === "organsvarlig")?.userId;
	return {
		...(responsibleUserId ? { responsibleUserId } : {}),
		...(orgResponsibleUserId ? { orgResponsibleUserId } : {}),
		helperUserIds: organizers.filter((o) => o.role === "medhjelper").map((o) => o.userId),
	};
}

export function buildTeamOrganizers(
	organizers: readonly Organizer[],
	current: TeamIds,
	next: TeamIds,
): Organizer[] {
	const team = new Set([next.responsibleUserId, next.orgResponsibleUserId, ...next.helperUserIds]);
	const retainedResponsibles = organizers.filter(
		(o) =>
			o.role === "hovedansvarlig" && o.userId !== current.responsibleUserId && !team.has(o.userId),
	);
	const retainedOrgResponsibles = organizers.filter(
		(o) =>
			o.role === "organsvarlig" && o.userId !== current.orgResponsibleUserId && !team.has(o.userId),
	);
	return [
		...(next.responsibleUserId
			? [{ userId: next.responsibleUserId, role: "hovedansvarlig" as const }]
			: []),
		...retainedResponsibles.map(({ userId }) => ({ userId, role: "hovedansvarlig" as const })),
		...(next.orgResponsibleUserId
			? [{ userId: next.orgResponsibleUserId, role: "organsvarlig" as const }]
			: []),
		...retainedOrgResponsibles.map(({ userId }) => ({ userId, role: "organsvarlig" as const })),
		...next.helperUserIds.map((userId) => ({ userId, role: "medhjelper" as const })),
	];
}

export function listEventOrganizers(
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
		orgResponsible: team.orgResponsibleUserId ? await ctx.db.get(team.orgResponsibleUserId) : null,
		helpers: await loadUsers(ctx, team.helperUserIds),
	};
}

export async function loadEventTeam(
	ctx: QueryCtx,
	eventId: Id<"events">,
	preferredResponsibleId?: Id<"users">,
): Promise<NavetTeam> {
	return loadTeam(
		ctx,
		buildOrganizerTeam(await listEventOrganizers(ctx, eventId), preferredResponsibleId),
	);
}

export async function loadApplicationTeam(
	ctx: QueryCtx,
	application: Doc<"companyApplications">,
): Promise<TeamIds> {
	if (application.eventId && (await ctx.db.get(application.eventId))) {
		return buildOrganizerTeam(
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

export async function findApplicationFoodItem(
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
	return loadTeam(ctx, await loadApplicationTeam(ctx, application));
}

export function buildTeamFields({ responsible, orgResponsible, helpers }: NavetTeam) {
	return {
		...(responsible
			? { responsibleUserId: responsible._id, responsibleName: formatFullName(responsible) }
			: {}),
		...(orgResponsible ? { orgResponsibleName: formatFullName(orgResponsible) } : {}),
		helpers: helpers.map((helper) => ({ userId: helper._id, name: formatFullName(helper) })),
	};
}

export function toPlanRow(
	application: Doc<"companyApplications">,
	team: NavetTeam,
	logoUrl: string | null,
): PlanRow {
	return {
		_id: application._id,
		status: application.status,
		...(application.assignedDate ? { assignedDate: application.assignedDate } : {}),
		companyName: application.registry.name,
		...(logoUrl ? { logoUrl } : {}),
		productId: application.productId,
		maxStudents: application.maxStudents,
		...buildTeamFields(team),
		...(application.eventId ? { eventId: application.eventId } : {}),
	};
}

export async function findCompanyProfile(
	ctx: QueryCtx | MutationCtx,
	{ companyId, orgNumber }: Pick<Doc<"companyApplications">, "companyId" | "orgNumber">,
): Promise<Doc<"companies"> | null> {
	return companyId
		? await ctx.db.get(companyId)
		: await findCompanyByOrgNumber(ctx, toCompanyProfileOrgNumber(orgNumber));
}

export async function listCompanyNames(
	ctx: QueryCtx,
	application: Doc<"companyApplications">,
): Promise<string[]> {
	const profile = await findCompanyProfile(ctx, application);
	return [application.registry.name, profile?.name, application.newCompany?.displayName].filter(
		(name) => name !== undefined,
	);
}

export const getSubmittedAt = ({ submittedAt, _creationTime }: Doc<"companyApplications">) =>
	submittedAt ?? _creationTime;

export async function isProfileMissing(ctx: QueryCtx, application: Doc<"companyApplications">) {
	if (application.eventId || application.newCompany) return false;
	return !(await findCompanyProfile(ctx, application));
}

export async function findApplicationLogoUrl(
	ctx: QueryCtx,
	{ newCompany }: Pick<Doc<"companyApplications">, "newCompany">,
	company: Doc<"companies"> | null,
): Promise<string | null> {
	if (company) return await resolveLogoUrl(ctx, company);
	return newCompany ? await ctx.storage.getUrl(newCompany.logo) : null;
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
		if (!(await hasUserRole(ctx, userId, internalRoles))) {
			throw new ConvexError("Medhjelperne må være interne medlemmer.");
		}
	}
}

export async function loadApplicationHistory(
	ctx: QueryCtx,
	applicationId: Id<"companyApplications">,
) {
	const offers = await ctx.db
		.query("companyApplicationOffers")
		.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
		.collect();
	const activity = await ctx.db
		.query("companyApplicationActivity")
		.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
		.collect();
	return { offers, activity };
}

export async function findCompanyComment(
	ctx: QueryCtx,
	applicationId: Id<"companyApplications">,
): Promise<string | null> {
	for await (const { actor, comment } of ctx.db
		.query("companyApplicationActivity")
		.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
		.order("desc"))
		if (actor === "company" && comment) return comment;
	return null;
}
