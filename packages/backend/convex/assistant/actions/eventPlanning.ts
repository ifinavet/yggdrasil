import { EVENT_CHECKLIST } from "@workspace/shared/events/checklist";
import {
	ANSWER_CHOICES,
	formatAgeRestriction,
	PLANNING_FIELDS,
	VENUE_CHOICES,
} from "@workspace/shared/events/planning";
import { renderMarkdown } from "@workspace/shared/markdown";
import { FOOD_PURCHASERS } from "@workspace/shared/semester/labels";
import { convertOsloDateTime, getOsloDay } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import {
	buildInvitationPreview,
	ensurePlanning,
	findEventPlanning,
	loadEventPlanning,
	parseAnswers,
	queryUnresolvedEmails,
	serializeEventSnapshot,
} from "../../events/planning/helpers";
import type { QueryCtx } from "../../functions";
import {
	type Action,
	allowInternals,
	buildTextInput,
	defineAction,
	emailInput,
	getChange,
	listValues,
	timeInput,
} from "./define";
import { countOffers, describeDiscardedAnswers, eventFields } from "./eventTargets";
import {
	eventTarget,
	findEvent,
	findFoodItem,
	findProduct,
	findRecentEvent,
	formatDateTime,
	formatHtml,
	getEventPath,
	getMarkdownChange,
	MISSING_FOOD_ERROR,
	updateDateTime,
} from "./targets";

const CONTACT_STEP = EVENT_CHECKLIST.flatMap((phase) => [...phase.steps]).find(
	({ id }) => id === "company-contact",
);
const FOOD_BUYERS = { company: "Bedriften", navet: "Navet", undecided: "Bestemmes senere" };
const { planning } = api.events;

async function loadPlanning(ctx: QueryCtx, event: Doc<"events">) {
	const savedPlanning = await findEventPlanning(ctx, event._id);
	return {
		...(await loadEventPlanning(ctx, event)),
		companyId: event.hostingCompany,
		revision: savedPlanning?.revision ?? 0,
		isCompanyReplaced: savedPlanning !== null && savedPlanning.companyId !== event.hostingCompany,
	};
}

export const sendInvitation: Action = defineAction({
	description:
		"Send bedriften e-posten med skjemaet der de fyller ut opplysninger om arrangementet. Ta bare med kontaktperson eller produkt hvis de mangler eller skal byttes.",
	input: z.object({
		...eventTarget,
		contactName: buildTextInput(150).optional(),
		contactEmail: emailInput.optional(),
		product: eventFields.product.optional(),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { contactName, contactEmail, product, ...target }) => {
		const event = await findEvent(ctx, target, Date.now());
		const savedPlanning = await loadPlanning(ctx, event);
		const newProduct = product && (await findProduct(ctx, product));
		const hasNewPreparation = Boolean(
			savedPlanning.isCompanyReplaced || contactName || contactEmail || newProduct,
		);
		const preparation = {
			...pick(savedPlanning, ["contactName", "contactEmail", "signature", "productId", "answers"]),
			...(contactName ? { contactName } : {}),
			...(contactEmail ? { contactEmail } : {}),
			...(newProduct ? { productId: newProduct._id } : {}),
		};
		const { blockers, envelope } = await buildInvitationPreview(
			ctx,
			{ ...savedPlanning, ...preparation },
			event,
		);
		const [blocker] = blockers;
		if (blocker) throw new ConvexError(blocker);
		const agreedProduct = preparation.productId && (await ctx.db.get(preparation.productId));
		return {
			title: `Send e-post til ${preparation.contactName} om ${event.title}`,
			changes: listValues({
				...(await describeDiscardedAnswers(ctx, event)),
				"E-post til": envelope.to,
				"Kopi til": envelope.cc.join(", "),
				Produkt: agreedProduct ? agreedProduct.name : undefined,
				Emne: envelope.subject,
				Tekst: envelope.text,
			}),
			path: getEventPath(event),
			save: async () => {
				const { revision } = await ensurePlanning(ctx, event);
				if (hasNewPreparation)
					await ctx.runMutation(planning.admin.savePreparation, {
						eventId: event._id,
						revision,
						...preparation,
					});
				const currentPlanning = await ensurePlanning(ctx, event);
				const { fingerprint } = await buildInvitationPreview(ctx, currentPlanning, event);
				await ctx.runMutation(planning.admin.send, {
					eventId: event._id,
					revision: currentPlanning.revision,
					fingerprint,
				});
			},
		};
	},
});

async function requireAnswers(ctx: QueryCtx, event: Doc<"events">) {
	const currentPlanning = await findEventPlanning(ctx, event._id);
	const submission =
		currentPlanning?.latestSubmissionId && (await ctx.db.get(currentPlanning.latestSubmissionId));
	if (!currentPlanning || submission?.status !== "ready")
		throw new ConvexError("Det finnes ingen svar fra bedriften som venter på godkjenning.");
	return { currentPlanning, submission };
}

const answerChoice = z.enum(["yes", "no", "unsure"]);
const answerFields = {
	title: eventFields.title.optional(),
	teaser: eventFields.teaser.optional(),
	description: buildTextInput(PLANNING_FIELDS.description.max)
		.optional()
		.describe("Hele beskrivelsen i markdown."),
	location: buildTextInput(PLANNING_FIELDS.location.max).optional(),
	capacity: eventFields.seats.optional(),
	startTime: timeInput.optional(),
	language: eventFields.language.optional(),
	venue: z.enum(["campus", "escape", "own", "other", "unsure"]).optional(),
	foodAndDrinks: answerChoice.optional(),
	foodPurchasedBy: z.enum(FOOD_PURCHASERS).optional(),
	food: buildTextInput(PLANNING_FIELDS.food.max)
		.optional()
		.describe("Det bedriften ønsker av mat og drikke."),
	alcohol: answerChoice.optional().describe("Med yes blir det 18-årsgrense."),
	stand: answerChoice.optional(),
	standDetails: buildTextInput(PLANNING_FIELDS.standDetails.max).optional(),
	notes: buildTextInput(PLANNING_FIELDS.notes.max)
		.optional()
		.describe("Andre ønsker fra bedriften."),
};
const formatChoice = (choice: z.infer<typeof answerChoice>) => ANSWER_CHOICES[choice];

export const correctAnswers: Action = defineAction({
	description:
		"Rett på det bedriften svarte i skjemaet om arrangementet, før svarene godkjennes. Arrangementet endres ikke før de er godkjent med events.approvePlanning. Hent get_event_details først, og ta bare med det som skal rettes.",
	input: z.object({ ...eventTarget, ...answerFields }),
	isAllowed: allowInternals,
	plan: async (ctx, { event: search, eventDate, description, ...corrections }) => {
		const event = await findEvent(ctx, { event: search, eventDate }, Date.now());
		const { currentPlanning, submission } = await requireAnswers(ctx, event);
		const { draft } = submission;
		const answers = await parseAnswers(ctx, currentPlanning, event, {
			...draft,
			...corrections,
			...(description ? { description: renderMarkdown(description) } : {}),
		});
		return {
			title: `Rett på svarene fra bedriften om ${event.title}`,
			changes: [
				...getChange(PLANNING_FIELDS.title.label, draft.title, answers.title),
				...getChange(PLANNING_FIELDS.teaser.label, draft.teaser, answers.teaser),
				...getMarkdownChange(PLANNING_FIELDS.description.label, draft.description, description),
				...getChange(PLANNING_FIELDS.location.label, draft.location, answers.location),
				...getChange("Lokale", VENUE_CHOICES[draft.venue], VENUE_CHOICES[answers.venue]),
				...getChange("Plasser", String(draft.capacity), String(answers.capacity)),
				...getChange("Starter", draft.startTime, answers.startTime),
				...getChange("Språk", draft.language, answers.language),
				...getChange(
					"Servering",
					formatChoice(draft.foodAndDrinks),
					formatChoice(answers.foodAndDrinks),
				),
				...getChange(
					"Kjøper inn maten",
					FOOD_BUYERS[draft.foodPurchasedBy],
					FOOD_BUYERS[answers.foodPurchasedBy],
				),
				...getChange(PLANNING_FIELDS.food.label, draft.food, answers.food),
				...getChange("Alkohol", formatChoice(draft.alcohol), formatChoice(answers.alcohol)),
				...getChange("Stand", formatChoice(draft.stand), formatChoice(answers.stand)),
				...getChange("Om standen", draft.standDetails, answers.standDetails),
				...getChange(PLANNING_FIELDS.notes.label, draft.notes, answers.notes),
			],
			path: getEventPath(event),
			save: () =>
				ctx.runMutation(planning.admin.saveReview, {
					submissionId: submission._id,
					revision: submission.revision,
					answers,
				}),
		};
	},
});

export const approvePlanning: Action = defineAction({
	description:
		"Godkjenn det bedriften svarte i skjemaet om arrangementet. Da får arrangementet tekstene og tallene deres og publiseres. Ta med mat eller åpning av påmeldingen når det mangler eller skal endres. Vil brukeren rette på svarene først, bruker du events.correctAnswers, og godkjenner etterpå.",
	input: z.object({
		...eventTarget,
		food: eventFields.food.optional(),
		registrationDate: eventFields.registrationDate.optional(),
		registrationTime: eventFields.registrationTime.optional(),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { food, registrationDate, registrationTime, ...target }) => {
		const event = await findEvent(ctx, target, Date.now());
		const { currentPlanning, submission } = await requireAnswers(ctx, event);
		const foodId = food ? (await findFoodItem(ctx, food))._id : event.foodItem;
		const foodItem = foodId && (await ctx.db.get(foodId));
		if (!foodItem) throw new ConvexError(MISSING_FOOD_ERROR);
		const hasNewOpening = registrationDate !== undefined || registrationTime !== undefined;
		if (!hasNewOpening && event.registrationOpens >= event.eventStart)
			throw new ConvexError("Spør brukeren når påmeldingen skal åpne.");
		const registrationOpens = updateDateTime(
			event.registrationOpens,
			registrationDate,
			registrationTime,
		);
		const answers = await parseAnswers(ctx, currentPlanning, event, submission.draft);
		const wantedProduct =
			answers.requestedProductId && answers.requestedProductId !== currentPlanning.productId
				? await ctx.db.get(answers.requestedProductId)
				: null;
		const expectedEvent = serializeEventSnapshot(event);
		const title = answers.title || event.title;
		const offerCount = await countOffers(ctx, event, answers.capacity);
		return {
			title:
				offerCount > 0
					? `Godkjenn svarene, publiser ${title} og tilby ${offerCount} på ventelisten plass`
					: `Godkjenn svarene fra bedriften og publiser ${title}`,
			changes: listValues({
				"Endret etter at bedriften svarte":
					submission.baseEvent === expectedEvent
						? undefined
						: "Noen har endret arrangementet i mellomtiden. Svarene fra bedriften erstatter det som står der nå",
				Tittel: answers.title,
				Intro: answers.teaser,
				Beskrivelse: formatHtml(answers.description),
				Tid: formatDateTime(convertOsloDateTime(getOsloDay(event.eventStart), answers.startTime)),
				Sted: answers.location,
				Plasser: String(answers.capacity),
				Språk: answers.language,
				Aldersgrense: formatAgeRestriction(answers.ageRestriction),
				Mat: foodItem.name,
				"Påmeldingen åpner": formatDateTime(registrationOpens),
				"Bedriften ønsker et annet produkt": wantedProduct?.name,
				[PLANNING_FIELDS.food.label]: answers.food,
				[PLANNING_FIELDS.notes.label]: answers.notes,
			}),
			path: getEventPath(event),
			save: async () => {
				const { ok, error } = await ctx.runMutation(planning.admin.approve, {
					submissionId: submission._id,
					revision: submission.revision,
					expectedEvent,
					acknowledgeChanges: true,
					foodItem: foodItem._id,
					registrationOpens,
				});
				if (!ok) throw new ConvexError(error ?? "Arrangementet ble ikke publisert.");
			},
		};
	},
});

export const resendInvitation: Action = defineAction({
	description:
		"Send e-posten med skjemaet til bedriften på nytt når den ikke kom frem. Er adressen feil, åpner du planleggingen med events.reopenPlanning og sender til riktig adresse med events.sendInvitation.",
	input: z.object(eventTarget),
	isAllowed: allowInternals,
	plan: async (ctx, target) => {
		const event = await findEvent(ctx, target, Date.now());
		const currentPlanning = await findEventPlanning(ctx, event._id);
		const failedEmails = currentPlanning
			? await queryUnresolvedEmails(ctx, currentPlanning._id).collect()
			: [];
		const email = failedEmails.filter(({ kind }) => kind === "invitation").at(-1);
		if (!email) throw new ConvexError("Ingen e-post til bedriften har feilet.");
		return {
			title: `Send skjemaet om ${event.title} til bedriften på nytt`,
			changes: listValues({
				"E-post til": email.envelope.to,
				"Kopi til": email.envelope.cc.join(", "),
				Emne: email.envelope.subject,
				Tekst: email.envelope.text,
			}),
			path: getEventPath(event),
			save: () => ctx.runMutation(planning.admin.retryEmail, { id: email._id }),
		};
	},
});

export const resolveManually: Action = defineAction({
	description:
		"Marker at bedriften er fulgt opp utenom Bifrost, slik at skjemaet til bedriften ikke trengs. En lenke de har fått, slutter å virke.",
	input: z.object({
		...eventTarget,
		note: buildTextInput(2000).describe("Hvordan bedriften er fulgt opp."),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { note, ...target }) => {
		const event = await findRecentEvent(ctx, target);
		return {
			title: `Marker bedriften som fulgt opp for ${event.title}`,
			changes: listValues({
				Oppfølging: note,
				"Krysses av i sjekklisten": event.completedChecklistSteps?.includes("company-contact")
					? undefined
					: CONTACT_STEP?.label,
				...(await describeDiscardedAnswers(ctx, event)),
			}),
			path: getEventPath(event),
			save: () => ctx.runMutation(planning.admin.resolveManually, { eventId: event._id, note }),
		};
	},
});

export const reopenPlanning: Action = defineAction({
	description:
		"Åpne planleggingen med bedriften på nytt, så invitasjonen kan sendes en gang til. En lenke de har fått, slutter å virke.",
	input: z.object(eventTarget),
	isAllowed: allowInternals,
	plan: async (ctx, target) => {
		const event = await findEvent(ctx, target, Date.now());
		const currentPlanning = await findEventPlanning(ctx, event._id);
		const isOpen = !currentPlanning || currentPlanning.status === "preparing";
		return {
			title: "Åpne planleggingen med bedriften på nytt",
			changes: isOpen
				? []
				: listValues({
						Arrangement: event.title,
						...(await describeDiscardedAnswers(ctx, event)),
					}),
			path: getEventPath(event),
			save: () => ctx.runMutation(planning.admin.reopen, { eventId: event._id }),
		};
	},
});
