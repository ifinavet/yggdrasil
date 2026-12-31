import { z } from "zod";
import { JOB_LISTING_ORDER_EMAIL } from "../constants/contact";
import { JOB_TYPES } from "../constants/job-types";

export const JOB_LISTING_ORDER_PATH = "/bestill-stillingsannonse";
export const JOB_LISTINGS_PATH = "/job-listings";
export const JOB_LISTING_ORDER_CONFIRM_PATH = `${JOB_LISTING_ORDER_PATH}/bekreft`;
export const ORDER_RECEIPT_REDIRECT_SECONDS = 60;

export function buildJobListingOrderUrl(huginOrigin: string): string {
	return `${huginOrigin}${JOB_LISTING_ORDER_PATH}`;
}

export const MAX_LISTING_TEASER_LENGTH = 500;

export const JOB_LISTING_ORDER_DEFAULTS = {
	intro: `Annonsene publiseres manuelt etter at vi har gått gjennom bestillingen. Spørsmål kan sendes til ${JOB_LISTING_ORDER_EMAIL}.`,
	jobTypes: [...JOB_TYPES],
	titleMaxLength: 40,
	teaserMaxLength: 85,
	open: true,
};

const WHOLE_NUMBER_MESSAGE = "Oppgi et helt tall.";

export const jobListingOrderSettingsSchema = z.object({
	intro: z.string().trim().min(1, "Skriv en intro.").max(1000, "Introen kan ha høyst 1000 tegn."),
	jobTypes: z
		.array(
			z
				.string()
				.trim()
				.min(1, "En ansettelsesform kan ikke være tom.")
				.max(40, "En ansettelsesform kan ha høyst 40 tegn."),
		)
		.min(1, "Legg til minst én ansettelsesform.")
		.max(20, "Legg til høyst 20 ansettelsesformer.")
		.refine((types) => new Set(types).size === types.length, "Ansettelsesformene må være unike."),
	titleMaxLength: z
		.number(WHOLE_NUMBER_MESSAGE)
		.int(WHOLE_NUMBER_MESSAGE)
		.min(10, "Tittelen må tillate minst 10 tegn.")
		.max(200, "Tittelen kan tillate høyst 200 tegn."),
	teaserMaxLength: z
		.number(WHOLE_NUMBER_MESSAGE)
		.int(WHOLE_NUMBER_MESSAGE)
		.min(20, "Introen må tillate minst 20 tegn.")
		.max(MAX_LISTING_TEASER_LENGTH, `Introen kan tillate høyst ${MAX_LISTING_TEASER_LENGTH} tegn.`),
	open: z.boolean(),
});

export type JobListingOrderSettings = z.infer<typeof jobListingOrderSettingsSchema>;
