import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import type { MutationCtx } from "../functions";

export async function requireMutablePeriod(
	ctx: MutationCtx,
	periodId: Id<"admissionPeriods">,
): Promise<Doc<"admissionPeriods">> {
	await requireRole(ctx, adminRoles);
	const period = await ctx.db.get(periodId);
	if (!period) throw new ConvexError("Fant ikke opptaksperioden.");
	if (period.status === "closing") throw new ConvexError("Opptaksperioden er stengt.");
	return period;
}

export async function requireMutableApplication(
	ctx: MutationCtx,
	applicationId: Id<"admissionApplications">,
	expectedRevision: number,
) {
	const caller = await requireRole(ctx, adminRoles);
	const application = await ctx.db.get(applicationId);
	if (!application) throw new ConvexError("Fant ikke søknaden.");
	const period = await requireMutablePeriod(ctx, application.periodId);
	if (application.revision !== expectedRevision)
		throw new ConvexError("Søknaden er endret. Last den inn på nytt.");
	return { caller, application, period };
}
