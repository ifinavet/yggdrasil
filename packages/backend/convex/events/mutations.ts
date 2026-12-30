import { EVENT_CHECKLIST } from "@workspace/shared/events/checklist";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import { syncFeedbackCampaign } from "../feedback/delivery/campaigns";
import { internalMutation, type MutationCtx, mutation } from "../functions";
import { enqueueSystemMessage } from "../iam/notifications";
import { getBifrostOrigin } from "../lib/origins";
import { resolveEventProduct } from "../products/sales";
import { syncApplicationWithEvent } from "../semesterPlanning/events";
import { requireFoodItem } from "./food";
import {
	insertEventWithOrganizers,
	saveRegistrationPhase,
	scheduleRegistrationPhase,
	setEventOrganizers,
} from "./helper";
import { patchEventTrackingChanges } from "./history";
import { makeStatusPending } from "./registrations/mutations";
import { editableEventFields, organizerRoleValidator } from "./schema";
import { queueEventNotification } from "./slack/state";
import { ensureEventSlug } from "./slugs";

async function scheduleRegistrationOpenAlert(
	ctx: MutationCtx,
	event: {
		_id: Id<"events">;
		registrationOpens: number;
		eventStart: number;
		published: boolean;
		externalEvent: boolean;
	},
) {
	const now = Date.now();
	if (!event.published || event.externalEvent || event.eventStart <= now) {
		return;
	}

	const args = { eventId: event._id, registrationOpens: event.registrationOpens };
	if (event.registrationOpens <= now) {
		await ctx.scheduler.runAfter(0, internal.events.mutations.sendRegistrationOpenAlert, args);
	} else {
		await ctx.scheduler.runAt(
			event.registrationOpens,
			internal.events.mutations.sendRegistrationOpenAlert,
			args,
		);
	}
}

const eventMutationArgs = {
	...editableEventFields,
	foodItem: v.id("foodItems"),
	productId: v.optional(v.id("products")),
	organizers: v.array(
		v.object({
			userId: v.id("users"),
			role: organizerRoleValidator,
		}),
	),
};

export const update = mutation({
	args: { id: v.id("events"), ...eventMutationArgs },
	handler: async (
		ctx,
		{
			id: eventId,
			title,
			teaser,
			description,
			eventStart,
			registrationOpens,
			participationLimit,
			location,
			foodItem,
			language,
			ageRestriction,
			externalEvent,
			externalUrl,
			hostingCompany,
			published,
			productId,
			organizers,
		},
	) => {
		const user = await requireRole(ctx, internalRoles);
		await requireFoodItem(ctx, foodItem);

		const event = await ctx.db.get(eventId);
		if (!event) {
			throw new ConvexError("Arrangementet ble ikke funnet.");
		}

		const slug = await ensureEventSlug(ctx, event, { title, eventStart });

		await patchEventTrackingChanges(
			ctx,
			event,
			{
				title,
				teaser,
				description,
				eventStart,
				registrationOpens,
				participationLimit,
				location,
				foodItem,
				language,
				ageRestriction,
				externalEvent,
				externalUrl,
				hostingCompany,
				published,
				wasPublished: event.published || event.wasPublished,
				slug,
				...(await resolveEventProduct(ctx, productId, event)),
			},
			user._id,
		);
		if (event.registrationOpens !== registrationOpens || (!event.published && published)) {
			await scheduleRegistrationOpenAlert(ctx, {
				_id: eventId,
				registrationOpens,
				eventStart,
				published,
				externalEvent,
			});
		}
		if (event.registrationOpens !== registrationOpens || event.eventStart !== eventStart) {
			await scheduleRegistrationPhase(ctx, eventId);
		}

		await syncFeedbackCampaign(ctx, eventId);

		await setEventOrganizers(ctx, eventId, organizers);
		await syncApplicationWithEvent(ctx, event, { type: "internal", userId: user._id });

		const waitlistLength = await ctx.db
			.query("registrations")
			.withIndex("by_eventIdStatusAndRegistrationTime", (q) =>
				q.eq("eventId", eventId).eq("status", "waitlist"),
			)
			.collect();

		if (participationLimit - event.participationLimit > 0 && waitlistLength)
			await updateWaitlist(ctx, event._id, participationLimit - event.participationLimit);
	},
});

export const updateWaitlist = async (
	ctx: MutationCtx,
	eventId: Id<"events">,
	numOfNewPlaces: number,
) => {
	const waitlistRegistrations = await ctx.db
		.query("registrations")
		.withIndex("by_eventIdStatusAndRegistrationTime", (q) =>
			q.eq("eventId", eventId).eq("status", "waitlist"),
		)
		.order("asc")
		.collect();

	const event = await ctx.db.get(eventId);
	if (!event) {
		throw new ConvexError(`Arrangementet med ID ${eventId} ble ikke funnet.`);
	}

	for (const registration of waitlistRegistrations.slice(0, numOfNewPlaces)) {
		await makeStatusPending(ctx, registration, event);
	}
};

export const updatePublishedStatus = mutation({
	args: {
		ids: v.array(v.id("events")),
		newPublishedStatus: v.boolean(),
	},
	handler: async (ctx, { ids, newPublishedStatus }) => {
		await requireRole(ctx, internalRoles);

		for (const id of ids) {
			const event = await ctx.db.get(id);
			if (!event) throw new ConvexError("Arrangementet ble ikke funnet.");
			await ctx.db.patch(id, {
				published: newPublishedStatus,
				wasPublished: event.published || event.wasPublished,
				...(newPublishedStatus ? { slug: await ensureEventSlug(ctx, event) } : {}),
			});
			await syncFeedbackCampaign(ctx, id);
		}
	},
});

export const create = mutation({
	args: eventMutationArgs,
	handler: async (
		ctx,
		{
			title,
			teaser,
			description,
			eventStart,
			registrationOpens,
			participationLimit,
			location,
			foodItem,
			language,
			ageRestriction,
			externalEvent,
			externalUrl,
			hostingCompany,
			published,
			productId,
			organizers,
		},
	) => {
		await requireRole(ctx, internalRoles);
		await requireFoodItem(ctx, foodItem);

		const eventId = await insertEventWithOrganizers(
			ctx,
			{
				title,
				teaser,
				description,
				eventStart,
				registrationOpens,
				participationLimit,
				location,
				foodItem,
				language,
				ageRestriction,
				externalEvent,
				externalUrl,
				hostingCompany,
				published,
				...(await resolveEventProduct(ctx, productId)),
			},
			organizers,
		);
		await scheduleRegistrationOpenAlert(ctx, {
			_id: eventId,
			registrationOpens,
			eventStart,
			published,
			externalEvent,
		});
	},
});

export const sendRegistrationOpenAlert = internalMutation({
	args: { eventId: v.id("events"), registrationOpens: v.number() },
	returns: v.null(),
	handler: async (ctx, { eventId, registrationOpens }) => {
		const event = await ctx.db.get(eventId);
		const now = Date.now();
		if (
			event &&
			event.registrationOpens === registrationOpens &&
			registrationOpens <= now &&
			event.eventStart > now &&
			event.published &&
			!event.externalEvent
		) {
			const previousNotice = await ctx.db
				.query("eventRegistrationOpenNotices")
				.withIndex("by_eventId_and_registrationOpens", (q) =>
					q.eq("eventId", eventId).eq("registrationOpens", registrationOpens),
				)
				.first();
			if (!previousNotice) {
				await ctx.db.insert("eventRegistrationOpenNotices", {
					eventId,
					registrationOpens,
					queuedAt: now,
				});
			}
			await queueEventNotification(
				ctx,
				eventId,
				`registration-open:${registrationOpens}`,
				"Påmeldingen er åpen! 🎉",
			);
			const origin = getBifrostOrigin();
			const title = event.title
				.replaceAll("&", "&amp;")
				.replaceAll("<", "&lt;")
				.replaceAll(">", "&gt;");
			await enqueueSystemMessage(ctx, {
				since: previousNotice?._creationTime ?? now,
				channel: SYSTEM_ALERTS_CHANNEL,
				clientMsgId: `registration-open-${eventId}-${registrationOpens}`,
				text: [
					"🔔 *Påmeldingen har åpnet*",
					`*Arrangement:* ${title}`,
					`*Tidspunkt:* ${formatOsloDate(registrationOpens, DATE_PATTERNS.fullDateTime)}`,
					`<${origin}/events/${eventId}|Åpne arrangementet>`,
				].join("\n"),
			});
		}
		return null;
	},
});

/**
 * Brings an event's stored registration phase up to date at a scheduled boundary. Does nothing if
 * the event is gone or its times have changed since the job was scheduled.
 */
export const syncRegistrationPhase = internalMutation({
	args: { eventId: v.id("events"), registrationOpens: v.number(), eventStart: v.number() },
	returns: v.null(),
	handler: async (ctx, { eventId, registrationOpens, eventStart }) => {
		const event = await ctx.db.get(eventId);
		if (event?.registrationOpens === registrationOpens && event.eventStart === eventStart) {
			await saveRegistrationPhase(ctx, event, Date.now());
		}
		return null;
	},
});

export const catchUpRegistrationOpenAlerts = internalMutation({
	args: { cursor: v.optional(v.string()), now: v.optional(v.number()) },
	returns: v.null(),
	handler: async (ctx, args) => {
		const now = args.now ?? Date.now();
		const page = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) => q.gt("eventStart", now))
			.paginate({ cursor: args.cursor ?? null, numItems: 50 });
		const events = page.page.filter((event) => event.registrationOpens <= now);
		await Promise.all(
			events.map((event) =>
				ctx.runMutation(internal.events.mutations.sendRegistrationOpenAlert, {
					eventId: event._id,
					registrationOpens: event.registrationOpens,
				}),
			),
		);
		if (!page.isDone)
			await ctx.scheduler.runAfter(0, internal.events.mutations.catchUpRegistrationOpenAlerts, {
				cursor: page.continueCursor,
				now,
			});
		return null;
	},
});

export const setChecklistStep = mutation({
	args: { eventId: v.id("events"), stepId: v.string(), completed: v.boolean() },
	handler: async (ctx, { eventId, stepId, completed }) => {
		await requireRole(ctx, internalRoles);
		if (
			stepId === "description" ||
			!EVENT_CHECKLIST.some((phase) => phase.steps.some((step) => step.id === stepId))
		) {
			throw new ConvexError("Ukjent sjekklistepunkt.");
		}
		const event = await ctx.db.get(eventId);
		if (!event) throw new ConvexError("Arrangementet finnes ikke.");
		const steps = new Set(event.completedChecklistSteps ?? []);
		if (completed) steps.add(stepId);
		else steps.delete(stepId);
		await ctx.db.patch(eventId, { completedChecklistSteps: [...steps] });
	},
});
