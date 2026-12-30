import { MAX_LISTING_TEASER_LENGTH } from "@workspace/shared/job-listing-orders";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import z from "zod";

const formSchema = z.object({
	title: z.string("").min(1, "Tittel er påkrevd"),
	teaser: z
		.string()
		.min(1, "Vi trenger en liten teaser!")
		.max(MAX_LISTING_TEASER_LENGTH, `Teaser kan være maks ${MAX_LISTING_TEASER_LENGTH} tegn`),
	deadline: z.date("Dato og tid for når stillingsannonsen går ut"),
	description: z.string().min(1, "Det er veldig viktig med en beskrivelse av stillingsannonsen"),
	type: z.string().min(1, "Velg en ansettelsesform"),
	company: z.object({ name: z.string(), id: z.string() }, "Hvem utlyser stillingen?"),
	contacts: z
		.array(
			z.object({
				id: z.string().optional(),
				name: z.string().min(1, "Navn er påkrevd"),
				email: z.string().optional(),
				phone: z.string().optional(),
			}),
		)
		.min(1, { message: "Må ha minst en kontakt person" }),
	applicationUrl: z.string(),
});

export type JobListingFormValues = z.infer<typeof formSchema>;

export function buildJobListingFormSchema(latestDeadline?: Date) {
	if (!latestDeadline) return formSchema;
	return formSchema.refine((values) => values.deadline <= latestDeadline, {
		path: ["deadline"],
		message: `Fristen kan ikke være senere enn ${formatOsloDate(latestDeadline.getTime(), DATE_PATTERNS.dateTime)}`,
	});
}
