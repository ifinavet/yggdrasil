import { EVENT_CHECKLIST } from "@workspace/shared/events/checklist";
import { PLANNING_FIELDS } from "@workspace/shared/events/planning";
import { convertOsloDateTime, getOsloDay } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import {
	buildInitialPlanning,
	buildInvitationPreview,
	ensurePlanning,
	findEventPlanning,
	parseAnswers,
	serializeEventSnapshot,
} from "../../events/planning/helpers";
import type { QueryCtx } from "../../functions";
import { type Action, buildTextInput, defineAction, listValues } from "./define";
import { countOffers, eventFields } from "./eventTargets";
import {
	eventTarget,
	findEvent,
	findFoodItem,
	findProduct,
	findRecentEvent,
	formatDateTime,
	formatHtml,
	getEventPath,
	updateDateTime,
} from "./targets";

const CONTACT_STEP = EVENT_CHECKLIST.flatMap((phase) => [...phase.steps]).find(
	({ id }) => id === "company-contact",
);
const { planning } = api.events;
const isAllowed = () => true;

async function loadPlanning(ctx: QueryCtx, event: Doc<"events">) {
	const savedPlanning = await findEventPlanning(ctx, event._id);
	const isCompanyReplaced =
		savedPlanning !== null && savedPlanning.companyId !== event.hostingCompany;
	if (savedPlanning && !isCompanyReplaced) return { ...savedPlanning, isCompanyReplaced };
	return {
		...(await buildInitialPlanning(ctx, event)),
		...(isCompanyReplaced ? { contactName: "", contactEmail: "" } : {}),
		companyId: event.hostingCompany,
		revision: savedPlanning?.revision ?? 0,
		isCompanyReplaced,
	};
}

async function describeDiscardedAnswers(ctx: QueryCtx, event: Doc<"events">) {
	const currentPlanning = await findEventPlanning(ctx, event._id);
	const submission =
		currentPlanning?.latestSubmissionId && (await ctx.db.get(currentPlanning.latestSubmissionId));
	return {
		"Lenken bedriften har fått": currentPlanning?.tokenHash ? "Slutter å virke" : undefined,
		"Svarene fra bedriften":
			submission?.status === "ready" ? "Kan ikke lenger godkjennes" : undefined,
	};
}

export const sendInvitation: Action = defineAction({
	description:
		"Send bedriften e-posten med skjemaet der de fyller ut opplysninger om arrangementet. Ta bare med kontaktperson eller produkt hvis de mangler eller skal byttes.",
	input: z.object({
		...eventTarget,
		contactName: buildTextInput(150).optional(),
		contactEmail: z.email().max(254).toLowerCase().optional(),
		product: eventFields.product.optional(),
	}),
	isAllowed,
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

export const approvePlanning: Action = defineAction({
	description:
		"Godkjenn det bedriften svarte i skjemaet om arrangementet. Da får arrangementet tekstene og tallene deres og publiseres. Ta med mat eller åpning av påmeldingen når det mangler eller skal endres. Vil brukeren rette på svarene først, må det gjøres i Bifrost.",
	input: z.object({
		...eventTarget,
		food: eventFields.food.optional(),
		registrationDate: eventFields.registrationDate.optional(),
		registrationTime: eventFields.registrationTime.optional(),
	}),
	isAllowed,
	plan: async (ctx, { food, registrationDate, registrationTime, ...target }) => {
		const event = await findEvent(ctx, target, Date.now());
		const currentPlanning = await findEventPlanning(ctx, event._id);
		const submission =
			currentPlanning?.latestSubmissionId && (await ctx.db.get(currentPlanning.latestSubmissionId));
		if (!currentPlanning || submission?.status !== "ready")
			throw new ConvexError("Det finnes ingen svar fra bedriften som venter på godkjenning.");
		const foodId = food ? (await findFoodItem(ctx, food))._id : event.foodItem;
		const foodItem = foodId && (await ctx.db.get(foodId));
		if (!foodItem)
			throw new ConvexError("Arrangementet mangler mat. Spør brukeren hva som skal serveres.");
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
				Aldersgrense: answers.ageRestriction === "18" ? "18 år" : "Ingen aldersgrense",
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

export const resolveManually: Action = defineAction({
	description:
		"Marker at bedriften er fulgt opp utenom Bifrost, slik at skjemaet til bedriften ikke trengs. En lenke de har fått, slutter å virke.",
	input: z.object({
		...eventTarget,
		note: buildTextInput(2000).describe("Hvordan bedriften er fulgt opp."),
	}),
	isAllowed,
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
	isAllowed,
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
