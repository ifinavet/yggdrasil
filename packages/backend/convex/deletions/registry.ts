import { ConvexError } from "convex/values";
import { adminRoles, internalRoles, requireRole } from "../auth/accessRights";
import { registrationRules } from "../events/registrations/undo";
import type { MutationCtx } from "../functions";
import {
	companyApplicationRules,
	draftEventRules,
	planEventRules,
	semesterRules,
} from "../semesterPlanning/undo";
import { internalGroupRules, internalMemberRules } from "../users/organization/undo";
import { type Deletion, deletedRows, type KindRules, requireDeletedRow } from "./rules";
import type { DeletionKind } from "./tables";

async function requireOneMainSponsor(ctx: MutationCtx, deletion: Deletion) {
	const [company] = await deletedRows(ctx, deletion, "companies");
	if (!company?.mainSponsor) return;
	const mainSponsor = await ctx.db
		.query("companies")
		.filter((q) => q.eq(q.field("mainSponsor"), true))
		.first();
	if (mainSponsor) {
		throw new ConvexError(
			`${mainSponsor.name} er blitt hovedsponsor i mellomtiden, så ${company.name} kan ikke gjenopprettes.`,
		);
	}
}

async function requireListingCompany(ctx: MutationCtx, deletion: Deletion) {
	const [listing] = await deletedRows(ctx, deletion, "jobListings");
	if (listing && !(await ctx.db.get(listing.company))) {
		throw new ConvexError("Bedriften til stillingsannonsen er slettet. Gjenopprett den først.");
	}
}

async function requireNoNewPoint(ctx: MutationCtx, deletion: Deletion) {
	const { registrationId } = await requireDeletedRow(ctx, deletion, "points");
	if (!registrationId) return;
	const newPoint = await ctx.db
		.query("points")
		.withIndex("by_registrationId_removedAt", (q) =>
			q.eq("registrationId", registrationId).eq("removedAt", undefined),
		)
		.first();
	if (newPoint) {
		throw new ConvexError("Studenten har fått en ny prikk for det samme arrangementet.");
	}
}

export const DELETION_RULES: Record<DeletionKind, KindRules> = {
	company: {
		requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
		requireRestorable: requireOneMainSponsor,
	},
	companyApplication: companyApplicationRules,
	draftEvent: draftEventRules,
	internalGroup: internalGroupRules,
	internalMember: internalMemberRules,
	jobListing: {
		requireRightToUndo: (ctx) => requireRole(ctx, internalRoles),
		requireRestorable: requireListingCompany,
	},
	planEvent: planEventRules,
	point: {
		requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
		requireRestorable: requireNoNewPoint,
		restoredFields: { removedAt: undefined, removedBy: undefined, removalReason: undefined },
	},
	registration: registrationRules,
	semester: semesterRules,
};
