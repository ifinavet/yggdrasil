import { ConvexError } from "convex/values";
import { adminRoles, internalRoles, requireRole } from "../auth/accessRights";
import { findCompanyByOrgNumber } from "../companies/helper";
import { ATTENDANCE_POINTS } from "../events/registrations/attendancePoints";
import { registrationRules } from "../events/registrations/undo";
import type { MutationCtx } from "../functions";
import {
	companyApplicationRules,
	draftEventRules,
	planEventRules,
	semesterRules,
} from "../semesterPlanning/undo";
import {
	boardPositionRules,
	internalGroupRules,
	internalMemberRules,
} from "../users/organization/undo";
import { type Deletion, type KindRules, loadDeletedRows, requireDeletedRow } from "./rules";
import type { DeletionKind } from "./tables";

async function requireOneMainSponsor(ctx: MutationCtx, deletion: Deletion) {
	const [company] = await loadDeletedRows(ctx, deletion, "companies");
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

async function requireFreeOrgNumber(ctx: MutationCtx, deletion: Deletion) {
	const { orgNumber } = await requireDeletedRow(ctx, deletion, "companies");
	const registered = await findCompanyByOrgNumber(ctx, orgNumber);
	if (registered) {
		throw new ConvexError(
			`${registered.name} er allerede registrert med samme organisasjonsnummer.`,
		);
	}
}

function createCompanyGuard(table: "billingAddresses" | "companyContacts", label: string) {
	return async (ctx: MutationCtx, deletion: Deletion) => {
		const { companyId } = await requireDeletedRow(ctx, deletion, table);
		if (!companyId || !(await ctx.db.get(companyId))) {
			throw new ConvexError(`Bedriften til ${label} er slettet. Gjenopprett den først.`);
		}
	};
}

async function requireListingCompany(ctx: MutationCtx, deletion: Deletion) {
	const [listing] = await loadDeletedRows(ctx, deletion, "jobListings");
	if (listing && !(await ctx.db.get(listing.company))) {
		throw new ConvexError("Bedriften til stillingsannonsen er slettet. Gjenopprett den først.");
	}
}

async function requireDeservedPoint(ctx: MutationCtx, deletion: Deletion) {
	const { registrationId, severity } = await requireDeletedRow(ctx, deletion, "points");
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
	const registration = await ctx.db.get(registrationId);
	const attendance = registration?.attendanceStatus;
	if (registration && (!attendance || ATTENDANCE_POINTS[attendance] !== severity)) {
		throw new ConvexError("Oppmøtet er rettet i mellomtiden, så prikken gjelder ikke lenger.");
	}
}

export const DELETION_RULES: Record<DeletionKind, KindRules> = {
	billingAddress: {
		requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
		requireRestorable: createCompanyGuard("billingAddresses", "fakturaadressen"),
	},
	boardPosition: boardPositionRules,
	company: {
		requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
		requireRestorable: requireOneMainSponsor,
		requireRestorableLate: requireFreeOrgNumber,
	},
	companyApplication: companyApplicationRules,
	companyContact: {
		requireRightToUndo: (ctx) => requireRole(ctx, adminRoles),
		requireRestorable: createCompanyGuard("companyContacts", "kontaktpersonen"),
	},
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
		requireRestorable: requireDeservedPoint,
		restoredFields: { removedAt: undefined, removedBy: undefined, removalReason: undefined },
	},
	registration: registrationRules,
	semester: semesterRules,
};
