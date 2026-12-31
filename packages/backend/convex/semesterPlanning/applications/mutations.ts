import {
	type ApplicationForm,
	applicationEditSchema,
	getStudentCapIssue,
	MISSING_PRODUCT,
} from "@workspace/shared/semester/application";
import { isActiveStatus } from "@workspace/shared/semester/labels";
import { MAX_INTERNAL_NOTES_LENGTH } from "@workspace/shared/semester/limits";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { claimBilling, dropUnclaimedAddress, linkBilling } from "../../companies/billingAddresses";
import { upsertContact } from "../../companies/contacts";
import { type DeletionReceipt, deletionReceipt, softDelete } from "../../deletions/softDelete";
import { type MutationCtx, mutation } from "../../functions";
import { findInvoice } from "../../invoicing/schedule";
import { parseOrThrow } from "../../lib/validators";
import { resolveEventProduct } from "../../products/sales";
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
	setApplicationFood,
	setApplicationTeam,
} from "../events";
import { supersedePendingOffers } from "../offers/helper";
import { applicationForm, rejectionReason } from "../schema";
import { requireSemester } from "../semesters/helper";
import { findCompanyProfile, requireApplication } from "./helper";

function requireActiveApplication(application: Doc<"companyApplications">): void {
	if (!isActiveStatus(application.status)) {
		throw new ConvexError("Søknaden er arkivert eller avslått.");
	}
}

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

export const assignDate = mutation({
	args: { applicationId: v.id("companyApplications"), date: v.union(v.string(), v.null()) },
	returns: v.object({
		outsideAvailable: v.boolean(),
		deletion: v.union(deletionReceipt, v.null()),
	}),
	handler: async (ctx, { applicationId, date }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		requireActiveApplication(application);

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

export const reject = mutation({
	args: { ...closeApplicationArgs, reason: v.optional(rejectionReason) },
	returns: v.union(deletionReceipt, v.null()),
	handler: (ctx, { applicationId, comment, reason }) =>
		closeApplication(ctx, applicationId, "rejected", comment, reason),
});

export const withdraw = mutation({
	args: closeApplicationArgs,
	returns: v.union(deletionReceipt, v.null()),
	handler: (ctx, { applicationId, comment }) =>
		closeApplication(ctx, applicationId, "withdrawn", comment),
});

export const reopen = mutation({
	args: { applicationId: v.id("companyApplications") },
	returns: v.null(),
	handler: async (ctx, { applicationId }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		if (isActiveStatus(application.status)) {
			throw new ConvexError("Bare avslåtte og trukne søknader kan gjenåpnes.");
		}
		const isEventMissing = application.eventId && !(await ctx.db.get(application.eventId));

		await transitionApplicationStatus(ctx, application, "applied", actor, {
			patch: {
				assignedDate: undefined,
				rejectionReason: undefined,
				...(isEventMissing ? { eventId: undefined } : {}),
			},
		});
		return null;
	},
});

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
		const invoice = await findInvoice(ctx, { kind: "companyApplication", applicationId });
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

export const updatePlanningDetails = mutation({
	args: {
		applicationId: v.id("companyApplications"),
		responsibleUserId: v.optional(v.union(v.id("users"), v.null())),
		orgResponsibleUserId: v.optional(v.union(v.id("users"), v.null())),
		helperUserIds: v.optional(v.array(v.id("users"))),
		internalNotes: v.optional(v.string()),
		foodItem: v.optional(v.id("foodItems")),
		room: v.optional(v.string()),
	},
	returns: v.null(),
	handler: async (
		ctx,
		{ applicationId, responsibleUserId, orgResponsibleUserId, helperUserIds, foodItem, ...notes },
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
		if (foodItem) await setApplicationFood(ctx, application, foodItem);
		await ctx.db.patch(
			applicationId,
			Object.fromEntries(
				Object.entries(notes).map(([field, note]) => [field, note.trim() || undefined]),
			),
		);
		return null;
	},
});

export const createEvent = mutation({
	args: { applicationId: v.id("companyApplications") },
	returns: v.id("events"),
	handler: async (ctx, { applicationId }) => {
		const actor = await requireEditorActor(ctx);
		return ensureDraftEvent(ctx, await requireApplication(ctx, applicationId), actor);
	},
});

const { fields } = applicationForm;

async function buildEditedBilling(
	ctx: MutationCtx,
	application: Doc<"companyApplications">,
	input: ApplicationForm["billing"],
	hostId?: Id<"companies">,
) {
	const companyId = hostId ?? (await findCompanyProfile(ctx, application))?._id;
	const { addressId } = application.billing;
	const billing = await linkBilling(ctx, companyId, input, addressId);
	if (billing.addressId !== addressId) await dropUnclaimedAddress(ctx, addressId);
	return hostId ? await claimBilling(ctx, hostId, billing) : billing;
}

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
			additionalInfo: v.optional(v.union(v.string(), v.null())),
		}),
	},
	returns: v.null(),
	handler: async (ctx, { applicationId, details }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);

		const product = await ctx.db.get(details.productId ?? application.productId);
		if (product?.category !== "event") throw new ConvexError(MISSING_PRODUCT);
		const { consent, ...form } = parseOrThrow(
			applicationEditSchema,
			{
				...application,
				...details,
				billing: details.billing,
				productId: product._id,
				additionalInfo:
					details.additionalInfo === null
						? undefined
						: (details.additionalInfo ?? application.additionalInfo),
				consent: true,
			},
			"Søknaden er ugyldig.",
		);
		const capIssue = getStudentCapIssue(product, form.maxStudents);
		if (capIssue) throw new ConvexError(capIssue);
		const event = application.eventId ? await ctx.db.get(application.eventId) : null;
		const billing = form.billing
			? await buildEditedBilling(ctx, application, form.billing, event?.hostingCompany)
			: application.billing;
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
			billing,
			targetDegrees: form.targetDegrees,
			targetStudyPrograms: form.targetStudyPrograms,
			additionalInfo: form.additionalInfo,
		});
		if (event) {
			await ctx.db.patch(event._id, await resolveEventProduct(ctx, product._id, event));
			const company = details.contact && (await findCompanyProfile(ctx, application));
			if (company?._id === event.hostingCompany)
				await upsertContact(ctx, event.hostingCompany, form.contact);
		}
		await logApplicationActivity(ctx, applicationId, "details_changed", actor);
		return null;
	},
});
