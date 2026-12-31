import { MAX_FOOD_NAME_LENGTH } from "@workspace/shared/events/food";
import { PLANNING_FIELDS } from "@workspace/shared/events/planning";
import { z } from "zod";
import type { Doc } from "../../_generated/dataModel";
import { countRegistrationsWithStatus } from "../../events/helper";
import { findEventPlanning } from "../../events/planning/helpers";
import type { MutationCtx, QueryCtx } from "../../functions";
import { buildTextInput, dateInput, timeInput } from "./define";

export const eventFields = {
	title: buildTextInput(200),
	teaser: buildTextInput(PLANNING_FIELDS.teaser.max).describe(
		"Kort intro som vises i listen over arrangementer.",
	),
	description: buildTextInput(20_000).describe("Hele beskrivelsen i markdown."),
	location: buildTextInput(200),
	seats: z.number().int().min(1).max(1000).describe("Antall plasser."),
	registrationDate: dateInput.describe("Datoen påmeldingen åpner, som ÅÅÅÅ-MM-DD."),
	registrationTime: timeInput.describe("Klokkeslettet påmeldingen åpner, som TT:MM."),
	food: buildTextInput(MAX_FOOD_NAME_LENGTH).describe("Maten som serveres."),
	language: buildTextInput(50),
	ageRestriction: buildTextInput(100).describe("For eksempel 18 år eller Ingen aldersgrense."),
	product: buildTextInput(200).describe("Arrangementstypen. Se navnene i get_products."),
};

export async function countOffers(ctx: MutationCtx, event: Doc<"events">, seats: number) {
	const waitlistCount = await countRegistrationsWithStatus(ctx, event._id, "waitlist");
	return Math.min(waitlistCount, seats - event.participationLimit);
}

export async function describeDiscardedAnswers(ctx: QueryCtx, event: Doc<"events">) {
	const currentPlanning = await findEventPlanning(ctx, event._id);
	const submission =
		currentPlanning?.latestSubmissionId && (await ctx.db.get(currentPlanning.latestSubmissionId));
	return {
		"Lenken bedriften har fått": currentPlanning?.tokenHash ? "Slutter å virke" : undefined,
		"Svarene fra bedriften":
			submission?.status === "ready" ? "Kan ikke lenger godkjennes" : undefined,
	};
}
