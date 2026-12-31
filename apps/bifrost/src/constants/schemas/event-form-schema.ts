import type { Id } from "@workspace/backend/convex/dataModel";
import type { OrganizerRole } from "@workspace/shared/constants";
import { PLANNING_FIELDS } from "@workspace/shared/events/planning";
import z from "zod";

const MAX_TEASER_LENGTH = PLANNING_FIELDS.teaser.max;

const formSchema = z.object({
	title: z.string("").min(1, "Tittel er påkrevd"),
	teaser: z
		.string()
		.min(1, "Vi trenger en liten teaser!")
		.max(MAX_TEASER_LENGTH, `Teaser kan være maks ${MAX_TEASER_LENGTH} tegn`),
	eventDate: z.date("Dato og tid for arrangementet er påkrevd"),
	registrationDate: z.date("Dato og tid for åpning av påmelding er påkrevd"),
	description: z.string().min(1, "Det er veldig viktig med en beskrivelse av arrangementet"),
	foodItem: z
		.string()
		.optional()
		.refine((foodItem) => foodItem !== undefined, "Skulle vi hatt noe mat kanskje?"),
	location: z.string().min(1, "Hvor skal arrangementet foregå?"),
	ageRestrictions: z.string().min(1, "Hvem alle få lov til å være på arrangementet?"),
	language: z.string().min(1, "Husk å spesifisere språk"),
	participantsLimit: z.number("Deltakergrense er påkrevd"),
	hostingCompany: z.object(
		{ name: z.string(), id: z.string() },
		"Hvem skal arrangere arrangementet?",
	),
	organizers: z
		.array(
			z.object({
				userId: z.custom<Id<"users">>(),
				role: z.custom<OrganizerRole>(),
			}),
		)
		.min(1, { message: "Må ha minst en arrangør" }),
	externalUrl: z.string().optional(),
	externalEvent: z.boolean(),
	productId: z.string().optional(),
});

export function buildEventFormSchema(productRequired: boolean) {
	return formSchema.refine((values) => !productRequired || Boolean(values.productId), {
		message: "Velg et produkt",
		path: ["productId"],
	});
}

export type EventFormValues = z.infer<typeof formSchema>;
