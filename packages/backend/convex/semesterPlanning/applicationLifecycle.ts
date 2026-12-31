import {
	type ApplicationStatus,
	formatClosedLabel,
	isActiveStatus,
	STATUS_LABELS,
} from "@workspace/shared/semester/labels";
import { isIsoDate } from "@workspace/shared/time";
import { ConvexError, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { requireSemesterPlanner } from "./access";
import { canTransition, isUnsettledApplicationStatus } from "./rules";
import type { activityActor, applicationActivityType } from "./schema";
import { requireSemester } from "./semesters/helper";

export type Actor =
	| { type: "internal"; userId: Id<"users"> }
	| { type: Exclude<Infer<typeof activityActor>, "internal"> };

export type InternalActor = Extract<Actor, { type: "internal" }>;

export async function requireEditorActor(ctx: MutationCtx): Promise<InternalActor> {
	const user = await requireSemesterPlanner(ctx);
	return { type: "internal", userId: user._id };
}

type ActivityDetails = Pick<
	Doc<"companyApplicationActivity">,
	"fromStatus" | "toStatus" | "date" | "offerId" | "comment"
>;

export async function logApplicationActivity(
	ctx: MutationCtx,
	applicationId: Id<"companyApplications">,
	type: Infer<typeof applicationActivityType>,
	actor: Actor,
	details: ActivityDetails = {},
): Promise<Id<"companyApplicationActivity">> {
	return await ctx.db.insert("companyApplicationActivity", {
		applicationId,
		type,
		actor: actor.type,
		...(actor.type === "internal" ? { actorUserId: actor.userId } : {}),
		...details,
	});
}

export async function transitionApplicationStatus(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	to: ApplicationStatus,
	actor: Actor,
	options: {
		patch?: Partial<Omit<Doc<"companyApplications">, "_id" | "_creationTime" | "status">>;
		offerId?: Id<"companyApplicationOffers">;
		comment?: string;
	} = {},
): Promise<void> {
	const from = application.status;
	if (!canTransition(from, to)) {
		throw new ConvexError(`Kan ikke gå fra «${STATUS_LABELS[from]}» til «${STATUS_LABELS[to]}».`);
	}

	await ctx.db.patch(application._id, { ...options.patch, status: to });
	if (from === "confirmed" || isUnsettledApplicationStatus(to)) {
		const semester = await ctx.db.get(application.semesterId);
		if (semester?.planFinalizedAt !== undefined) {
			await ctx.db.patch(semester._id, { planFinalizedAt: undefined, planFinalizedBy: undefined });
		}
	}
	await logApplicationActivity(ctx, application._id, "status_changed", actor, {
		fromStatus: from,
		toStatus: to,
		...(options.offerId ? { offerId: options.offerId } : {}),
		...(options.comment ? { comment: options.comment } : {}),
	});
}

export async function reinstateConfirmation(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	actor: Actor,
	booking: { assignedDate: string; eventId: Id<"events"> },
): Promise<void> {
	await ctx.db.patch(application._id, { ...booking, status: "confirmed" });
	await logApplicationActivity(ctx, application._id, "status_changed", actor, {
		fromStatus: application.status,
		toStatus: "confirmed",
	});
}

export async function findActiveApplicationOnDate(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
	date: string,
	excludedId?: Id<"companyApplications">,
): Promise<Doc<"companyApplications"> | null> {
	const dateApplications = await ctx.db
		.query("companyApplications")
		.withIndex("by_semesterId_and_assignedDate", (q) =>
			q.eq("semesterId", semesterId).eq("assignedDate", date),
		)
		.collect();

	return (
		dateApplications.find(
			(application) => application._id !== excludedId && isActiveStatus(application.status),
		) ?? null
	);
}

export async function requireAssignableDate(
	ctx: QueryCtx | MutationCtx,
	application: Doc<"companyApplications">,
	date: string,
): Promise<void> {
	const semester = await requireSemester(ctx, application.semesterId);
	if (semester.status === "closed") throw new ConvexError("Semesteret er stengt.");
	if (!isIsoDate(date)) throw new ConvexError("Ugyldig dato.");

	const semesterDate = await ctx.db
		.query("semesterDates")
		.withIndex("by_semesterId_and_date", (q) =>
			q.eq("semesterId", application.semesterId).eq("date", date),
		)
		.first();
	if (!semesterDate) throw new ConvexError("Datoen finnes ikke i semesteret.");
	if (semesterDate.closedLabel !== undefined) {
		throw new ConvexError(`Datoen er stengt: ${formatClosedLabel(semesterDate.closedLabel)}.`);
	}

	const activeApplication = await findActiveApplicationOnDate(
		ctx,
		application.semesterId,
		date,
		application._id,
	);
	if (activeApplication)
		throw new ConvexError(`Datoen er allerede gitt til ${activeApplication.registry.name}.`);
}
