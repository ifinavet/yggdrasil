import { EVENT_CHECKLIST } from "@workspace/shared/events/checklist";
import {
	convertOsloDateTime,
	DATE_PATTERNS,
	DAY_MS,
	formatOsloDate,
	getOsloDay,
} from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { countRegistrationsWithStatus } from "../../events/helper";
import { getEditableEventFields } from "../../events/schema";
import { getDefaultForm } from "../../feedback/forms/helpers";
import type { MutationCtx } from "../../functions";
import { listEventOrganizers } from "../../semesterPlanning/applications/helper";
import { eventSearchInput, RECENT_DAYS, searchEvents } from "../eventSearch";
import { type Action, dateInput, defineAction, getChange, requireMatch, timeInput } from "./define";

type Search = [target: { event: string; eventDate?: string }, earliestStart: number];
const steps = EVENT_CHECKLIST.flatMap((phase) => [...phase.steps]).filter(
	({ id }) => id !== "description",
);

const eventTarget = {
	event: eventSearchInput,
	eventDate: dateInput
		.optional()
		.describe("Datoen arrangementet har nå. Bruk den når flere passer."),
};

const stepDescription = steps.map(({ id, label }) => `${id} = ${label}`).join("; ");
const isAllowed = () => true;
const formatSeats = (count: number) => (count === 1 ? "1 plass" : `${count} plasser`);
const formatEventTime = (timestamp: number) =>
	formatOsloDate(timestamp, DATE_PATTERNS.weekdayDateTime);
const getEventPath = ({ _id }: Doc<"events">) => `/events/${_id}`;

async function findEvent(ctx: MutationCtx, ...search: Search) {
	return requireMatch(
		await searchEvents(ctx, ...search),
		({ title, eventStart }) => `${title}, ${getOsloDay(eventStart)}`,
		"Fant ikke arrangementet. Sjekk navnet i get_events.",
	);
}

async function countOffers(ctx: MutationCtx, event: Doc<"events">, seats: number) {
	const waitlistCount = await countRegistrationsWithStatus(ctx, event._id, "waitlist");
	return Math.min(waitlistCount, seats - event.participationLimit);
}

export const update: Action = defineAction({
	description:
		"Endre tid, sted eller antall plasser på et arrangement som ikke har startet. Ta bare med det som skal endres.",
	input: z.object({
		...eventTarget,
		date: dateInput.optional().describe("Ny dato som ÅÅÅÅ-MM-DD."),
		time: timeInput.optional().describe("Nytt klokkeslett som TT:MM."),
		location: z.string().trim().min(1).max(200).optional().describe("Nytt sted."),
		seats: z.number().int().min(1).max(1000).optional().describe("Nytt antall plasser."),
	}),
	isAllowed,
	plan: async (ctx, input) => {
		const event = await findEvent(ctx, input, Date.now());
		const { foodItem } = event;
		if (!foodItem)
			throw new ConvexError(
				"Arrangementet mangler mat. Velg det på arrangementet i Bifrost først.",
			);
		const eventStart =
			input.date || input.time
				? convertOsloDateTime(
						input.date ?? getOsloDay(event.eventStart),
						input.time ?? formatOsloDate(event.eventStart, DATE_PATTERNS.time),
					)
				: event.eventStart;
		if (eventStart <= Date.now()) throw new ConvexError("Velg et tidspunkt frem i tid.");
		if (event.registrationOpens > eventStart)
			throw new ConvexError("Arrangementet kan ikke starte før påmeldingen åpner.");
		const location = input.location ?? event.location;
		const participationLimit = input.seats ?? event.participationLimit;
		const registeredCount = await countRegistrationsWithStatus(ctx, event._id, "registered");
		if (participationLimit < event.participationLimit && participationLimit < registeredCount)
			throw new ConvexError(`Det er allerede ${registeredCount} påmeldte.`);
		const offerCount = await countOffers(ctx, event, participationLimit);
		return {
			title:
				offerCount > 0
					? `Endre ${event.title} og tilby ${offerCount} på ventelisten plass`
					: `Endre ${event.title}`,
			changes: [
				...getChange("Tid", formatEventTime(event.eventStart), formatEventTime(eventStart)),
				...getChange("Sted", event.location, location),
				...getChange(
					"Plasser",
					formatSeats(event.participationLimit),
					formatSeats(participationLimit),
				),
			],
			path: getEventPath(event),
			save: async () =>
				ctx.runMutation(api.events.mutations.update, {
					id: event._id,
					...getEditableEventFields(event),
					eventStart,
					participationLimit,
					location,
					foodItem,
					productId: event.product?.productId,
					organizers: (await listEventOrganizers(ctx, event._id)).map(({ userId, role }) => ({
						userId,
						role,
					})),
				}),
		};
	},
});

export const setChecklistStep: Action = defineAction({
	description: `Kryss av eller fjern et kryss i sjekklisten til et arrangement. Punktene er ${stepDescription}.`,
	input: z.object({
		...eventTarget,
		step: z.enum(steps.map(({ id }) => id)),
		isDone: z.boolean().default(true),
	}),
	isAllowed,
	plan: async (ctx, { step, isDone, ...target }) => {
		const event = await findEvent(ctx, target, Date.now() - RECENT_DAYS * DAY_MS);
		const isChecked = event.completedChecklistSteps?.includes(step) ?? false;
		const label = steps.find(({ id }) => id === step)?.label ?? step;
		return {
			title: `${isDone ? "Kryss av" : "Fjern krysset"} i sjekklisten for ${event.title}`,
			changes: isChecked === isDone ? [] : [{ label: "Punkt", to: label }],
			path: getEventPath(event),
			save: () =>
				ctx.runMutation(api.events.mutations.setChecklistStep, {
					eventId: event._id,
					stepId: step,
					completed: isDone,
				}),
		};
	},
});

export const setFeedback: Action = defineAction({
	description:
		"Slå på eller av tilbakemeldingsskjemaet for et arrangement. Når det er på, sender Bifrost skjemaet til de som møtte opp.",
	input: z.object({ ...eventTarget, isEnabled: z.boolean().default(true) }),
	isAllowed,
	plan: async (ctx, { isEnabled, ...target }) => {
		const event = await findEvent(ctx, target, Date.now() - RECENT_DAYS * DAY_MS);
		if (event.externalEvent)
			throw new ConvexError("Arrangementet har ekstern påmelding og kan ikke få skjema.");
		const form = event.feedbackFormId
			? await ctx.db.get(event.feedbackFormId)
			: await getDefaultForm(ctx);
		if (!form) throw new ConvexError("Det mangler et standardskjema i Bifrost.");
		return {
			title: `${isEnabled ? "Slå på" : "Slå av"} tilbakemelding for ${event.title}`,
			changes:
				(event.feedbackEnabled === true) === isEnabled ? [] : [{ label: "Skjema", to: form.name }],
			path: getEventPath(event),
			save: () =>
				ctx.runMutation(api.feedback.events.updateEventFeedbackSettings, {
					eventId: event._id,
					enabled: isEnabled,
					formId: event.feedbackFormId,
				}),
		};
	},
});
