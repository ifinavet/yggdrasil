import { ORGANIZER_ROLE_LABELS, ORGANIZER_ROLES } from "@workspace/shared/constants";
import {
	EVENT_CHECKLIST,
	EVENT_TEXT_PLACEHOLDER,
	hasEventText,
} from "@workspace/shared/events/checklist";
import { REMINDER_INFO_MAX_LENGTH } from "@workspace/shared/events/reminder";
import { renderMarkdown } from "@workspace/shared/markdown";
import { isActiveStatus } from "@workspace/shared/semester/labels";
import { convertOsloDateTime, getOsloDay } from "@workspace/shared/time";
import { buildNameKey, pluralize } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { countRegistrationsWithStatus } from "../../events/helper";
import { getOrganizers } from "../../events/queries";
import { listReminderRecipients, loadReminderInfo } from "../../events/reminders/queries";
import { getEditableEventFields } from "../../events/schema";
import { getDefaultForm } from "../../feedback/forms/helpers";
import type { MutationCtx, QueryCtx } from "../../functions";
import { listEventOrganizers } from "../../semesterPlanning/applications/helper";
import { findApplicationForEvent } from "../../semesterPlanning/planEvents/helper";
import {
	type Action,
	allowInternals,
	buildTextInput,
	dateInput,
	defineAction,
	getChange,
	listValues,
	requirePersonMatch,
	timeInput,
} from "./define";
import { countOffers, describeDiscardedAnswers, eventFields } from "./eventTargets";
import {
	companyInput,
	eventTarget,
	findCompany,
	findEvent,
	findFoodItem,
	findInternal,
	findProduct,
	findRecentEvent,
	findUpcomingOrRecentEvent,
	formatDateTime,
	getEventPath,
	getMarkdownChange,
	getPublishState,
	hasPendingInvoice,
	MISSING_FOOD_ERROR,
	updateDateTime,
} from "./targets";

const steps = EVENT_CHECKLIST.flatMap((phase) => [...phase.steps]).filter(
	({ id }) => id !== "description",
);
const stepDescription = steps.map(({ id, label }) => `${id} = ${label}`).join("; ");
const roleDescription = ORGANIZER_ROLES.map((role) => `${role} = ${ORGANIZER_ROLE_LABELS[role]}`);

const { reminders } = api.events;
const formatSeats = (count: number) => pluralize(count, "plass", "plasser");

const OWN_REGISTRATION_LABEL = "På ifinavet.no";

const TEXT_KEYS = ["title", "teaser", "location", "language", "ageRestriction"] as const;

type Organizer = Pick<Doc<"eventOrganizers">, "userId" | "role">;
type EventChanges = Partial<ReturnType<typeof getEditableEventFields>> & {
	productId?: Id<"products">;
	organizers?: Organizer[];
};

function assertSchedule(eventStart: number, registrationOpens: number) {
	if (eventStart <= Date.now()) throw new ConvexError("Velg et tidspunkt frem i tid.");
	if (registrationOpens > eventStart)
		throw new ConvexError("Arrangementet kan ikke starte før påmeldingen åpner.");
}

function assertPublishable(texts: Readonly<Record<string, string>>) {
	const missingLabels = Object.keys(texts).filter((label) => !hasEventText(texts[label] ?? ""));
	if (missingLabels.length > 0)
		throw new ConvexError(
			`Arrangementet kan ikke publiseres ennå. Det mangler ${missingLabels.join(", ")}.`,
		);
}

const listOrganizers = async (ctx: MutationCtx, event: Doc<"events">): Promise<Organizer[]> =>
	(await listEventOrganizers(ctx, event._id)).map(({ userId, role }) => ({ userId, role }));

async function saveEvent(ctx: MutationCtx, event: Doc<"events">, changes: EventChanges) {
	const fields = { ...getEditableEventFields(event), ...changes };
	const { foodItem } = fields;
	if (!foodItem) throw new ConvexError(MISSING_FOOD_ERROR);
	return await ctx.runMutation(api.events.mutations.update, {
		id: event._id,
		productId: event.product?.productId,
		organizers: await listOrganizers(ctx, event),
		...fields,
		foodItem,
	});
}

async function describeApplicationMove(ctx: QueryCtx, event: Doc<"events">) {
	const application = await findApplicationForEvent(ctx, event._id);
	if (!application || !isActiveStatus(application.status)) return [];
	return listValues({
		Semesterplanen: `Søknaden fra ${application.registry.name} får samme dato`,
		Faktura: (await hasPendingInvoice(ctx, application._id)) ? "Følger den nye datoen" : undefined,
	});
}

const externalUrlInput = z
	.url({ protocol: /^https?$/ })
	.describe("Bare når påmeldingen skjer på en annen nettside.");

export const create: Action = defineAction({
	description:
		"Opprett et arrangement. Det lagres som et utkast, med mindre brukeren ber om at det publiseres. Tekster og sted som ikke er klare, kan utelates i et utkast.",
	input: z.object({
		title: eventFields.title,
		company: companyInput,
		date: dateInput,
		time: timeInput,
		registrationDate: eventFields.registrationDate,
		registrationTime: eventFields.registrationTime,
		seats: eventFields.seats,
		food: eventFields.food,
		product: eventFields.product,
		responsible: buildTextInput(100).describe("Navnet på den interne som er hovedansvarlig."),
		location: eventFields.location.default(EVENT_TEXT_PLACEHOLDER),
		teaser: eventFields.teaser.default(EVENT_TEXT_PLACEHOLDER),
		description: eventFields.description.default(EVENT_TEXT_PLACEHOLDER),
		language: eventFields.language.default("Norsk"),
		ageRestriction: eventFields.ageRestriction.default("Ingen aldersgrense"),
		externalUrl: externalUrlInput.optional(),
		isPublished: z.boolean().default(false),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { isPublished, seats, externalUrl, ...input }) => {
		const { title, teaser, description, location, language, ageRestriction } = input;
		const eventStart = convertOsloDateTime(input.date, input.time);
		const registrationOpens = convertOsloDateTime(input.registrationDate, input.registrationTime);
		assertSchedule(eventStart, registrationOpens);
		if (isPublished)
			assertPublishable({ tittel: title, intro: teaser, beskrivelse: description, sted: location });
		const company = await findCompany(ctx, input.company);
		const foodItem = await findFoodItem(ctx, input.food);
		const product = await findProduct(ctx, input.product);
		const responsible = await findInternal(ctx, input.responsible);
		return {
			title: isPublished ? "Publiser nytt arrangement" : "Nytt utkast til arrangement",
			changes: listValues({
				Tittel: title,
				Bedrift: company.name,
				Tid: formatDateTime(eventStart),
				"Påmelding åpner": formatDateTime(registrationOpens),
				Plasser: formatSeats(seats),
				Sted: location,
				Mat: foodItem.name,
				Produkt: product.name,
				Hovedansvarlig: responsible.name,
				Språk: language,
				Aldersgrense: ageRestriction,
				"Ekstern påmelding": externalUrl,
				Intro: teaser,
				Beskrivelse: description,
			}),
			path: "/events",
			save: () =>
				ctx.runMutation(api.events.mutations.create, {
					title,
					teaser,
					description: renderMarkdown(description),
					eventStart,
					registrationOpens,
					participationLimit: seats,
					location,
					foodItem: foodItem._id,
					language,
					ageRestriction,
					externalEvent: externalUrl !== undefined,
					externalUrl,
					hostingCompany: company._id,
					published: isPublished,
					productId: product._id,
					organizers: [{ userId: responsible.userId, role: "hovedansvarlig" }],
				}),
		};
	},
});

function assertSeatLimit(
	event: Doc<"events">,
	participationLimit: number,
	registeredCount: number,
) {
	if (participationLimit < event.participationLimit && participationLimit < registeredCount)
		throw new ConvexError(`Det er allerede ${registeredCount} påmeldte.`);
}

async function assertNoSeatHolders(ctx: QueryCtx, eventId: Id<"events">, registeredCount: number) {
	const offeredCount = await countRegistrationsWithStatus(ctx, eventId, "pending");
	const seatHolderCount = registeredCount + offeredCount;
	if (seatHolderCount > 0)
		throw new ConvexError(
			`${pluralize(seatHolderCount, "student", "studenter")} har allerede meldt seg på eller fått tilbud om plass hos Navet, så påmeldingen kan ikke flyttes.`,
		);
}

const getRegistrationLabel = (isExternal: boolean, url: string | undefined) =>
	isExternal ? url || "Ekstern, uten lenke" : OWN_REGISTRATION_LABEL;

export const update: Action = defineAction({
	description:
		"Endre tid, sted, plasser, påmelding, bedrift, mat, produkt eller tekster på et arrangement. Ta bare med det som skal endres. En ny beskrivelse erstatter hele den gamle. Tid, plasser og påmelding kan ikke endres etter at arrangementet har startet.",
	input: z.object({
		...eventTarget,
		date: dateInput.optional().describe("Ny dato som ÅÅÅÅ-MM-DD."),
		time: timeInput.optional().describe("Nytt klokkeslett som TT:MM."),
		company: companyInput.optional().describe("Bedriften som skal stå som arrangør i stedet."),
		externalUrl: externalUrlInput.optional(),
		hasOwnRegistration: z
			.literal(true)
			.optional()
			.describe("Ta den med når påmeldingen skal flyttes fra en annen nettside til ifinavet.no."),
		...z.object(eventFields).partial().shape,
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { date, time, seats, description, product, food, company, ...input }) => {
		const event = await findUpcomingOrRecentEvent(ctx, input);
		const hasNewTerms = [
			date,
			time,
			seats,
			input.registrationDate,
			input.registrationTime,
			input.externalUrl,
			input.hasOwnRegistration,
		].some((value) => value !== undefined);
		if (hasNewTerms && event.eventStart <= Date.now())
			throw new ConvexError(
				"Arrangementet har startet, så tid, plasser og påmelding kan ikke endres.",
			);
		const eventStart = updateDateTime(event.eventStart, date, time);
		const registrationOpens = updateDateTime(
			event.registrationOpens,
			input.registrationDate,
			input.registrationTime,
		);
		if (hasNewTerms) assertSchedule(eventStart, registrationOpens);
		const participationLimit = seats ?? event.participationLimit;
		const registeredCount = await countRegistrationsWithStatus(ctx, event._id, "registered");
		assertSeatLimit(event, participationLimit, registeredCount);
		const currentUrl = event.externalEvent ? event.externalUrl : undefined;
		const externalUrl = input.hasOwnRegistration ? undefined : (input.externalUrl ?? currentUrl);
		const isExternal =
			!input.hasOwnRegistration && (event.externalEvent || externalUrl !== undefined);
		if (isExternal && !event.externalEvent)
			await assertNoSeatHolders(ctx, event._id, registeredCount);
		const offerCount = await countOffers(ctx, event, participationLimit);
		const { title, teaser, location, language, ageRestriction } = {
			...pick(event, [...TEXT_KEYS]),
			...pick(input, [...TEXT_KEYS]),
		};
		const currentFood = event.foodItem ? await ctx.db.get(event.foodItem) : null;
		const newFood = food ? await findFoodItem(ctx, food) : currentFood;
		const newProduct = product ? await findProduct(ctx, product) : undefined;
		const currentCompany = await ctx.db.get(event.hostingCompany);
		const newCompany = company ? await findCompany(ctx, company) : currentCompany;
		const hasNewCompany = newCompany?._id !== currentCompany?._id;
		const hasNewDate = getOsloDay(eventStart) !== getOsloDay(event.eventStart);
		return {
			title:
				offerCount > 0
					? `Endre ${event.title} og tilby ${offerCount} på ventelisten plass`
					: `Endre ${event.title}`,
			changes: [
				...getChange("Tittel", event.title, title),
				...getChange("Bedrift", currentCompany?.name, newCompany?.name),
				...(hasNewCompany ? listValues(await describeDiscardedAnswers(ctx, event)) : []),
				...getChange("Tid", formatDateTime(event.eventStart), formatDateTime(eventStart)),
				...(hasNewDate ? await describeApplicationMove(ctx, event) : []),
				...getChange(
					"Påmelding åpner",
					formatDateTime(event.registrationOpens),
					formatDateTime(registrationOpens),
				),
				...getChange(
					"Påmelding",
					getRegistrationLabel(event.externalEvent, currentUrl),
					getRegistrationLabel(isExternal, externalUrl),
				),
				...getChange("Sted", event.location, location),
				...getChange(
					"Plasser",
					formatSeats(event.participationLimit),
					formatSeats(participationLimit),
				),
				...getChange("Mat", currentFood?.name, newFood?.name),
				...getChange("Produkt", event.product?.name, newProduct?.name ?? event.product?.name),
				...getChange("Språk", event.language, language),
				...getChange("Aldersgrense", event.ageRestriction, ageRestriction),
				...getChange("Intro", event.teaser, teaser),
				...getMarkdownChange("Beskrivelse", event.description, description),
			],
			path: getEventPath(event),
			save: () =>
				saveEvent(ctx, event, {
					title,
					teaser,
					location,
					language,
					ageRestriction,
					eventStart,
					registrationOpens,
					participationLimit,
					...(externalUrl === currentUrl && isExternal === event.externalEvent
						? {}
						: { externalUrl, externalEvent: isExternal }),
					...(newCompany ? { hostingCompany: newCompany._id } : {}),
					foodItem: newFood?._id,
					...(newProduct ? { productId: newProduct._id } : {}),
					...(description ? { description: renderMarkdown(description) } : {}),
				}),
		};
	},
});

export const setPublished: Action = defineAction({
	description: "Publiser eller avpubliser et arrangement som ikke har startet.",
	input: z.object({ ...eventTarget, isPublished: z.boolean() }),
	isAllowed: allowInternals,
	plan: async (ctx, { isPublished, ...target }) => {
		const event = await findEvent(ctx, target, Date.now());
		if (isPublished)
			assertPublishable({
				tittel: event.title,
				intro: event.teaser,
				beskrivelse: event.description,
				sted: event.location,
			});
		return {
			...getPublishState(event, isPublished),
			path: getEventPath(event),
			save: () =>
				ctx.runMutation(api.events.mutations.updatePublishedStatus, {
					ids: [event._id],
					newPublishedStatus: isPublished,
				}),
		};
	},
});

export const setOrganizer: Action = defineAction({
	description: `Legg til en intern som arrangør, eller bytt rollen til en som er det fra før. Rollene er ${roleDescription.join("; ")}.`,
	input: z.object({
		...eventTarget,
		person: buildTextInput(100).describe("Navnet på den interne."),
		role: z.enum(ORGANIZER_ROLES),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { person, role, ...target }) => {
		const event = await findEvent(ctx, target, Date.now());
		const { userId, name } = await findInternal(ctx, person);
		const organizers = await listOrganizers(ctx, event);
		const currentRole = organizers.find((organizer) => organizer.userId === userId)?.role;
		return {
			title: `Sett ${name} som arrangør for ${event.title}`,
			changes: getChange(
				"Rolle",
				currentRole && ORGANIZER_ROLE_LABELS[currentRole],
				ORGANIZER_ROLE_LABELS[role],
			),
			path: getEventPath(event),
			save: () =>
				saveEvent(ctx, event, {
					organizers: [
						...organizers.filter((organizer) => organizer.userId !== userId),
						{ userId, role },
					],
				}),
		};
	},
});

export const removeOrganizer: Action = defineAction({
	destructiveLabel: "Fjern arrangøren",
	description: "Fjern en arrangør fra et arrangement.",
	input: z.object({
		...eventTarget,
		person: buildTextInput(100).describe("Navnet på arrangøren."),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { person, ...target }) => {
		const event = await findUpcomingOrRecentEvent(ctx, target);
		const organizers = await getOrganizers(ctx, event._id);
		const { userId, name, role } = requirePersonMatch(
			organizers,
			person,
			`Fant ikke arrangøren. ${event.title} har ${organizers.map((row) => row.name).join(", ") || "ingen"}.`,
		);
		return {
			title: `Fjern arrangør fra ${event.title}`,
			changes: listValues({
				Navn: name,
				Rolle: ORGANIZER_ROLE_LABELS[role],
				Etterpå: organizers.length === 1 ? "Arrangementet har ingen arrangører" : undefined,
			}),
			path: getEventPath(event),
			save: async () =>
				saveEvent(ctx, event, {
					organizers: (await listOrganizers(ctx, event)).filter((row) => row.userId !== userId),
				}),
		};
	},
});

export const addFood: Action = defineAction({
	description: "Legg til et nytt matvalg som kan brukes på arrangementer.",
	input: z.object({ name: eventFields.food }),
	isAllowed: allowInternals,
	plan: async (ctx, { name }) => {
		const existingFood = await ctx.db
			.query("foodItems")
			.withIndex("by_nameKey", (q) => q.eq("nameKey", buildNameKey(name)))
			.first();
		return {
			title: "Legg til matvalg",
			changes: existingFood ? [] : [{ label: "Mat", to: name }],
			path: "/events",
			save: () => ctx.runMutation(api.events.food.createFoodItem, { name }),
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
	isAllowed: allowInternals,
	plan: async (ctx, { step, isDone, ...target }) => {
		const event = await findRecentEvent(ctx, target);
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
	isAllowed: allowInternals,
	plan: async (ctx, { isEnabled, ...target }) => {
		const event = await findRecentEvent(ctx, target);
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

export const closeFeedback: Action = defineAction({
	description:
		"Steng tilbakemeldingsskjemaet for et arrangement og lag rapporten nå. Etterpå kan ingen svare.",
	input: z.object(eventTarget),
	isAllowed: allowInternals,
	plan: async (ctx, target) => {
		const event = await findRecentEvent(ctx, target);
		return {
			title: "Steng skjemaet og lag rapporten",
			changes: [{ label: "Arrangement", to: event.title }],
			path: getEventPath(event),
			save: () => ctx.runMutation(api.feedback.events.closeEventFeedback, { eventId: event._id }),
		};
	},
});

const reminderText = buildTextInput(REMINDER_INFO_MAX_LENGTH).describe(
	"Det de påmeldte må vite, i tillegg til tid og sted som står der fra før.",
);

export const saveReminder: Action = defineAction({
	description: "Skriv eller endre teksten i påminnelsen til de påmeldte, uten å sende den.",
	input: z.object({ ...eventTarget, text: reminderText }),
	isAllowed: allowInternals,
	plan: async (ctx, { text, ...target }) => {
		const event = await findEvent(ctx, target, Date.now());
		return {
			title: `Lagre teksten i påminnelsen for ${event.title}`,
			changes: getChange("Tekst", await loadReminderInfo(ctx, event._id), text),
			path: getEventPath(event),
			save: () =>
				ctx.runMutation(reminders.mutations.saveReminderInfo, { eventId: event._id, text }),
		};
	},
});

export const sendReminder: Action = defineAction({
	description:
		"Send påminnelsen på e-post til alle som er påmeldt et arrangement. Uten tekst brukes den som er lagret.",
	input: z.object({ ...eventTarget, text: reminderText.optional() }),
	isAllowed: allowInternals,
	plan: async (ctx, { text: newText, ...target }) => {
		const event = await findEvent(ctx, target, Date.now());
		const text = newText ?? (await loadReminderInfo(ctx, event._id));
		const { length: recipientCount } = await listReminderRecipients(ctx, event._id);
		return {
			title: `Send påminnelse på e-post til ${pluralize(recipientCount, "påmeldt", "påmeldte")}`,
			changes: listValues({
				Arrangement: event.title,
				Tid: formatDateTime(event.eventStart),
				Sted: event.location,
				"Ekstra tekst": text,
			}),
			path: getEventPath(event),
			save: () =>
				ctx.runMutation(reminders.mutations.approveEventReminder, { eventId: event._id, text }),
		};
	},
});

export const resendReminder: Action = defineAction({
	description:
		"Prøv å sende påminnelsen til de påmeldte på nytt når den ble godkjent, men ikke levert.",
	input: z.object(eventTarget),
	isAllowed: allowInternals,
	plan: async (ctx, target) => {
		const event = await findEvent(ctx, target, Date.now());
		const { length: recipientCount } = await listReminderRecipients(ctx, event._id);
		return {
			title: `Send påminnelsen på nytt til ${pluralize(recipientCount, "påmeldt", "påmeldte")}`,
			changes: listValues({
				Arrangement: event.title,
				"Ekstra tekst": await loadReminderInfo(ctx, event._id),
			}),
			path: getEventPath(event),
			save: () => ctx.runMutation(reminders.mutations.retryEventReminder, { eventId: event._id }),
		};
	},
});
