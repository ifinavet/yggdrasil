import {
	type ApplicationStatus,
	closedDateLabel,
	STATUS_LABELS,
} from "@workspace/shared/semester/labels";
import { isIsoDate } from "@workspace/shared/time";
import { ConvexError, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../functions";
import { requireSemesterPlanner } from "./access";
import { canTransition, isActiveApplicationStatus, isUnsettledApplicationStatus } from "./rules";
import type { activityActor, applicationActivityType } from "./schema";
import { requireSemester } from "./semesters/helper";

/** Who performed an activity. A Navet member is also recorded by user id. */
export type Actor =
	| { type: "internal"; userId: Id<"users"> }
	| { type: Exclude<Infer<typeof activityActor>, "internal"> };

export type InternalActor = Extract<Actor, { type: "internal" }>;

/**
 * Requires the caller to be an editor, and returns them as the actor for the history.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 *
 * @throws - An error if the caller is not an editor.
 * @returns {Promise<InternalActor>} - The editor as an internal actor.
 */
export async function requireEditorActor(ctx: MutationCtx): Promise<InternalActor> {
	const user = await requireSemesterPlanner(ctx);
	return { type: "internal", userId: user._id };
}

type ActivityDetails = Pick<
	Doc<"companyApplicationActivity">,
	"fromStatus" | "toStatus" | "date" | "offerId" | "comment"
>;

/**
 * Appends a row to an application's history.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Id<"companyApplications">} applicationId - The application the entry belongs to.
 * @param {Infer<typeof applicationActivityType>} type - What happened.
 * @param {Actor} actor - Who did it.
 * @param {ActivityDetails} details - Optional status, date, offer and comment.
 *
 * @returns {Promise<Id<"companyApplicationActivity">>} - The id of the new history row.
 */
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

/**
 * Changes an application's status and records the change in its history. This is the only code
 * that writes `status`, so the transition rules and the history cannot drift apart. A change that
 * leaves «Bekreftet» or needs an offer or answer again reopens a finished semester plan.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Doc<"companyApplications">} application - The application as read in this transaction.
 * @param {ApplicationStatus} to - The new status.
 * @param {Actor} actor - Who made the change.
 * @param {object} options - Extra fields to patch, and the offer or comment to log with the change.
 *
 * @throws - An error if the change is not allowed from the current status.
 * @returns {Promise<void>} - Resolves when the status and history are written.
 */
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

/**
 * Finds the live application that holds a date in a semester, if any.
 *
 * @param {QueryCtx | MutationCtx} ctx - The Convex query or mutation context.
 * @param {Id<"semesters">} semesterId - The semester to look in.
 * @param {string} date - The day, as YYYY-MM-DD.
 * @param {Id<"companyApplications">} [exceptId] - An application to ignore, usually the caller's own.
 *
 * @returns {Promise<Doc<"companyApplications"> | null>} - The application holding the date, or null.
 */
export async function findActiveApplicationOnDate(
	ctx: QueryCtx | MutationCtx,
	semesterId: Id<"semesters">,
	date: string,
	exceptId?: Id<"companyApplications">,
): Promise<Doc<"companyApplications"> | null> {
	const onDate = await ctx.db
		.query("companyApplications")
		.withIndex("by_semesterId_and_assignedDate", (q) =>
			q.eq("semesterId", semesterId).eq("assignedDate", date),
		)
		.collect();

	return (
		onDate.find(
			(application) =>
				application._id !== exceptId && isActiveApplicationStatus(application.status),
		) ?? null
	);
}

/**
 * Refuses a date an application cannot have: in a closed semester, not a day in the semester,
 * closed by Navet, or held by another company. Shared by the plan and the event editor, so a date
 * is checked the same way wherever it is changed.
 *
 * @param {QueryCtx | MutationCtx} ctx - The Convex query or mutation context.
 * @param {Doc<"companyApplications">} application - The application to give the date.
 * @param {string} date - The day, as YYYY-MM-DD.
 *
 * @throws - A Norwegian error naming why the date cannot be given.
 * @returns {Promise<void>} - Resolves when the date can be given.
 */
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
		throw new ConvexError(`Datoen er stengt: ${closedDateLabel(semesterDate.closedLabel)}.`);
	}

	const holder = await findActiveApplicationOnDate(
		ctx,
		application.semesterId,
		date,
		application._id,
	);
	if (holder) throw new ConvexError(`Datoen er allerede gitt til ${holder.registry.name}.`);
}
