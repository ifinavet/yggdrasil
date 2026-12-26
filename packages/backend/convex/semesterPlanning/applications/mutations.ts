import { MISSING_PRODUCT, studentCapIssue } from "@workspace/shared/semester/application";
import { MAX_INTERNAL_NOTES_LENGTH } from "@workspace/shared/semester/limits";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { type DeletionReceipt, deletionReceipt, softDelete } from "../../deletions/softDelete";
import { type MutationCtx, mutation } from "../../functions";
import { invoiceFor } from "../../invoicing/schedule";
import { eventProductFields } from "../../products/sales";
import {
	type InternalActor,
	logApplicationActivity,
	requireAssignableDate,
	requireEditorActor,
	transitionApplicationStatus,
} from "../applicationLifecycle";
import {
	detachEvent,
	ensureDraftEvent,
	moveApplicationWithEvent,
	setApplicationTeam,
} from "../events";
import { supersedePendingOffers } from "../offers/helper";
import { isActiveApplicationStatus } from "../rules";
import { applicationForm, rejectionReason } from "../schema";
import { requireSemester } from "../semesters/helper";
import { parseApplicationForm } from "./confirmation";
import { requireApplication } from "./helper";

function refuseIfApplicationInactive(application: Doc<"companyApplications">): void {
	if (!isActiveApplicationStatus(application.status)) {
		throw new ConvexError("Søknaden er arkivert eller avslått.");
	}
}

/**
 * Moves an application to a new date or clears it. The old offer stops working, and an
 * application with an offer goes back to «Søkt» until a new offer is sent. A confirmed
 * application's unpublished event is deleted; a published one stops the move.
 */
async function setAssignedDate(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	date: string | undefined,
	actor: InternalActor,
): Promise<DeletionReceipt | null> {
	await supersedePendingOffers(ctx, application._id);

	let deletion: DeletionReceipt | null = null;
	if (application.status !== "applied") {
		deletion = await detachEvent(ctx, application, actor.userId);
		await transitionApplicationStatus(ctx, application, "applied", actor, {
			patch: { assignedDate: date, eventId: undefined },
		});
	} else {
		await ctx.db.patch(application._id, { assignedDate: date });
	}

	// A cleared date is logged with the date it had.
	const loggedDate = date ?? application.assignedDate;
	await logApplicationActivity(
		ctx,
		application._id,
		date ? "date_assigned" : "date_cleared",
		actor,
		loggedDate ? { date: loggedDate } : {},
	);
	return deletion;
}

/**
 * Gives an application a date, or clears it with null. Refuses closed dates, dates another
 * company holds and closed semesters. An application with an event moves the event with it and
 * stays confirmed; a confirmed one without an event goes back to «Søkt» and needs a new offer. A
 * date the company did not tick is allowed, and reported back so Bifrost can warn.
 *
 * @param {Id<"companyApplications">} applicationId - The application.
 * @param {string | null} date - The day as YYYY-MM-DD, or null to clear it.
 *
 * @throws - An error if the caller is not an editor, or the date cannot be given.
 * @returns {{ outsideAvailable: boolean, deletion: DeletionReceipt | null }} - Whether the company did
 * not tick the date, and how to undo it when the draft event was deleted.
 */
export const assignDate = mutation({
	args: { applicationId: v.id("companyApplications"), date: v.union(v.string(), v.null()) },
	returns: v.object({
		outsideAvailable: v.boolean(),
		deletion: v.union(deletionReceipt, v.null()),
	}),
	handler: async (ctx, { applicationId, date }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		refuseIfApplicationInactive(application);

		if (date === null) {
			const semester = await requireSemester(ctx, application.semesterId);
			if (semester.status === "closed") throw new ConvexError("Semesteret er stengt.");
			const deletion = application.assignedDate
				? await setAssignedDate(ctx, application, undefined, actor)
				: null;
			return { outsideAvailable: false, deletion };
		}

		await requireAssignableDate(ctx, application, date);
		if (application.assignedDate !== date) {
			const event = application.eventId ? await ctx.db.get(application.eventId) : null;
			if (event) await moveApplicationWithEvent(ctx, application, event, date, actor);
			else await setAssignedDate(ctx, application, date, actor);
		}

		return {
			outsideAvailable: !application.availableDates.includes(date),
			deletion: null,
		};
	},
});

const closeApplicationArgs = {
	applicationId: v.id("companyApplications"),
	comment: v.optional(v.string()),
};

/**
 * Rejects or withdraws an application and stops its offer link. An unpublished event is deleted;
 * a published one stops the change. Shared by reject and withdraw.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Id<"companyApplications">} applicationId - The application.
 * @param {"rejected" | "withdrawn"} status - The closing status.
 * @param {string} [comment] - Why, for the history.
 * @param {Infer<typeof rejectionReason>} [reason] - The reason code, stored on a rejection.
 *
 * @throws - An error if the caller is not an editor, the status does not allow the change, or the
 * event is published or has registrations.
 * @returns {Promise<DeletionReceipt | null>} - How to undo it when the draft event was deleted.
 */
async function closeApplication(
	ctx: MutationCtx,
	applicationId: Id<"companyApplications">,
	status: "rejected" | "withdrawn",
	comment: string | undefined,
	reason?: Infer<typeof rejectionReason>,
): Promise<DeletionReceipt | null> {
	const actor = await requireEditorActor(ctx);
	const application = await requireApplication(ctx, applicationId);

	const deletion = await detachEvent(ctx, application, actor.userId);
	await transitionApplicationStatus(ctx, application, status, actor, {
		patch: { eventId: undefined, ...(reason ? { rejectionReason: reason } : {}) },
		...(comment ? { comment } : {}),
	});
	await supersedePendingOffers(ctx, applicationId);
	return deletion;
}

/**
 * Rejects an application. Its offer link stops working.
 *
 * @param {Id<"companyApplications">} applicationId - The application.
 * @param {string} [comment] - Why, for the history.
 * @param {Infer<typeof rejectionReason>} [reason] - A reason code, kept for the board's statistics.
 *
 * @throws - An error if the caller is not an editor, or the status does not allow rejecting.
 * @returns {null} - Returns null when the application is rejected.
 */
export const reject = mutation({
	args: { ...closeApplicationArgs, reason: v.optional(rejectionReason) },
	returns: v.union(deletionReceipt, v.null()),
	handler: (ctx, { applicationId, comment, reason }) =>
		closeApplication(ctx, applicationId, "rejected", comment, reason),
});

/**
 * Marks an application as withdrawn. Its date is free again and its offer link stops working;
 * the date stays on the application for the history.
 *
 * @param {Id<"companyApplications">} applicationId - The application.
 * @param {string} [comment] - Why, for the history.
 *
 * @throws - An error if the caller is not an editor, or the application is already closed.
 * @returns {null} - Returns null when the application is withdrawn.
 */
export const withdraw = mutation({
	args: closeApplicationArgs,
	returns: v.union(deletionReceipt, v.null()),
	handler: (ctx, { applicationId, comment }) =>
		closeApplication(ctx, applicationId, "withdrawn", comment),
});

/**
 * Reopens a declined, rejected or withdrawn application as «Søkt». Its old date is cleared, since
 * another company may have been given it in the meantime, and so is a link to a deleted event.
 *
 * @param {Id<"companyApplications">} applicationId - The application.
 *
 * @throws - An error if the caller is not an editor, or the application is still live.
 * @returns {null} - Returns null when the application is reopened.
 */
export const reopen = mutation({
	args: { applicationId: v.id("companyApplications") },
	returns: v.null(),
	handler: async (ctx, { applicationId }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		if (isActiveApplicationStatus(application.status)) {
			throw new ConvexError("Bare avslåtte og trukne søknader kan gjenåpnes.");
		}
		const eventGone = application.eventId && !(await ctx.db.get(application.eventId));

		await transitionApplicationStatus(ctx, application, "applied", actor, {
			patch: {
				assignedDate: undefined,
				rejectionReason: undefined,
				...(eventGone ? { eventId: undefined } : {}),
			},
		});
		return null;
	},
});

/**
 * Deletes an archived («Arkivert») application with its offers, history and an invoice that was never
 * sent, so it no longer shows in «Fordeling» and «Søknader». An application that still has an event
 * or was invoiced is kept.
 *
 * @param {Id<"companyApplications">} applicationId - The deleted application.
 *
 * @throws - An error if the caller is not an editor, the application is not deleted, or it still
 * has an event or an invoice that has been sent.
 * @returns {DeletionReceipt} - How to undo it.
 */
export const remove = mutation({
	args: { applicationId: v.id("companyApplications") },
	returns: deletionReceipt,
	handler: async (ctx, { applicationId }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		if (application.status !== "withdrawn") {
			throw new ConvexError("Bare arkiverte søknader kan fjernes.");
		}
		if (application.eventId && (await ctx.db.get(application.eventId))) {
			throw new ConvexError("Søknaden har fortsatt et arrangement. Slett arrangementet først.");
		}
		const invoice = await invoiceFor(ctx, { kind: "companyApplication", applicationId });
		// An invoice opened again after it was sent is still a record of a sent invoice.
		if (invoice?.status === "sent" || invoice?.everSentAt !== undefined) {
			throw new ConvexError("Søknaden er fakturert, så den kan ikke fjernes.");
		}

		const offers = await ctx.db
			.query("companyApplicationOffers")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.collect();
		const activity = await ctx.db
			.query("companyApplicationActivity")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.collect();
		return await softDelete(ctx, {
			kind: "companyApplication",
			actor: actor.userId,
			rows: {
				companyApplications: [application],
				companyApplicationOffers: offers,
				companyApplicationActivity: activity,
				invoices: invoice ? [invoice] : [],
			},
		});
	},
});

/**
 * Updates who from Navet runs the event, the kontaktperson and medhjelpere, and the internal
 * notes. Once the event exists, the event's organizers change with it, so the plan and the event
 * editor show the same team. These changes are not written to the history.
 *
 * @param {Id<"companyApplications">} applicationId - The application.
 * @param {Id<"users"> | null} [responsibleUserId] - The kontaktperson from Navet, or null to clear.
 * @param {Id<"users">[]} [helperUserIds] - Up to MAX_HELPERS medhjelpere; an empty list clears them.
 * @param {string} [internalNotes] - Notes for editors; an empty string clears them.
 *
 * @throws - An error if the caller is not an editor, or a team member is not an internal member or
 * is picked twice.
 * @returns {null} - Returns null when the fields are saved.
 */
export const updatePlanningDetails = mutation({
	args: {
		applicationId: v.id("companyApplications"),
		responsibleUserId: v.optional(v.union(v.id("users"), v.null())),
		orgResponsibleUserId: v.optional(v.union(v.id("users"), v.null())),
		helperUserIds: v.optional(v.array(v.id("users"))),
		internalNotes: v.optional(v.string()),
		food: v.optional(v.string()),
		room: v.optional(v.string()),
	},
	returns: v.null(),
	handler: async (
		ctx,
		{ applicationId, responsibleUserId, orgResponsibleUserId, helperUserIds, ...notes },
	) => {
		await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);

		if (Object.values(notes).some((note) => note.length > MAX_INTERNAL_NOTES_LENGTH)) {
			throw new ConvexError(`Notatene kan ha høyst ${MAX_INTERNAL_NOTES_LENGTH} tegn.`);
		}

		if (
			responsibleUserId !== undefined ||
			orgResponsibleUserId !== undefined ||
			helperUserIds !== undefined
		) {
			await setApplicationTeam(ctx, application, {
				...(responsibleUserId !== undefined ? { responsibleUserId } : {}),
				...(orgResponsibleUserId !== undefined ? { orgResponsibleUserId } : {}),
				...(helperUserIds !== undefined ? { helperUserIds } : {}),
			});
		}
		await ctx.db.patch(
			applicationId,
			Object.fromEntries(
				Object.entries(notes).map(([field, note]) => [field, note.trim() || undefined]),
			),
		);
		return null;
	},
});

/**
 * Creates the unpublished draft event for a confirmed application, on its date and with its
 * kontaktperson and medhjelpere, or moves an existing unpublished one to the date. Navet fills in
 * the details on the event before publishing it.
 *
 * @param {Id<"companyApplications">} applicationId - The confirmed application.
 *
 * @throws - An error if the caller is not an editor, the application is not confirmed, the
 * semester has no start time for events, or the company has no profile in Bifrost.
 * @returns {Id<"events">} - The event.
 */
export const createEvent = mutation({
	args: { applicationId: v.id("companyApplications") },
	returns: v.id("events"),
	handler: async (ctx, { applicationId }) => {
		const actor = await requireEditorActor(ctx);
		return ensureDraftEvent(ctx, await requireApplication(ctx, applicationId), actor);
	},
});

const { fields } = applicationForm;

/**
 * Changes what the company wrote in the application: the event, the contact person and the
 * invoice details. The whole application is checked again with the rules from Hugin. The event is
 * not changed; it is edited on its own page.
 *
 * @param {Id<"companyApplications">} applicationId - The application.
 * @param {object} details - The fields to change; the rest are kept.
 *
 * @throws - An error if the caller is not an editor, or the changed application breaks a rule.
 * @returns {null} - Returns null when the application is saved.
 */
export const updateDetails = mutation({
	args: {
		applicationId: v.id("companyApplications"),
		details: v.object({
			contact: v.optional(fields.contact),
			productId: v.optional(v.id("products")),
			minStudents: v.optional(fields.minStudents),
			maxStudents: v.optional(fields.maxStudents),
			description: v.optional(fields.description),
			venue: v.optional(fields.venue),
			wantsToUseEscape: v.optional(fields.wantsToUseEscape),
			foodAndDrinks: v.optional(fields.foodAndDrinks),
			foodPurchasedBy: v.optional(fields.foodPurchasedBy),
			billing: v.optional(fields.billing),
			targetDegrees: v.optional(fields.targetDegrees),
			targetStudyPrograms: v.optional(fields.targetStudyPrograms),
			// null clears it; Convex drops a field sent as undefined.
			additionalInfo: v.optional(v.union(v.string(), v.null())),
		}),
	},
	returns: v.null(),
	handler: async (ctx, { applicationId, details }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);

		const product = await ctx.db.get(details.productId ?? application.productId);
		if (product?.category !== "event") throw new ConvexError(MISSING_PRODUCT);
		const { consent: _, ...form } = parseApplicationForm({
			...application,
			...details,
			productId: product._id,
			additionalInfo:
				details.additionalInfo === null
					? undefined
					: (details.additionalInfo ?? application.additionalInfo),
			consent: true,
		});
		const capIssue = studentCapIssue(product, form.maxStudents);
		if (capIssue) throw new ConvexError(capIssue);
		await ctx.db.patch(applicationId, {
			contact: form.contact,
			productId: product._id,
			minStudents: form.minStudents,
			maxStudents: form.maxStudents,
			description: form.description,
			venue: form.venue,
			wantsToUseEscape: form.wantsToUseEscape,
			foodAndDrinks: form.foodAndDrinks,
			foodPurchasedBy: form.foodPurchasedBy,
			billing: form.billing,
			targetDegrees: form.targetDegrees,
			targetStudyPrograms: form.targetStudyPrograms,
			additionalInfo: form.additionalInfo,
		});
		const event = application.eventId ? await ctx.db.get(application.eventId) : null;
		if (event) await ctx.db.patch(event._id, await eventProductFields(ctx, product._id, event));
		await logApplicationActivity(ctx, applicationId, "details_changed", actor);
		return null;
	},
});
