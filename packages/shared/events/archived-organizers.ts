import { z } from "zod";
import { ORGANIZER_ROLES } from "../constants/organizer-roles";
import { buildNormalizedEmailSchema } from "../iam";
import { archiveKey } from "./archive";

const NO_LISTS_MESSAGE = "Filen har ikke lister med personer og arrangementer.";

const archivedPersonSchema = z.object({
	key: archiveKey,
	name: z.string().trim().min(1).max(200),
	emails: z.array(buildNormalizedEmailSchema("En e-postadresse i filen er ugyldig.")).max(10),
});

const archivedEventOrganizersSchema = z.object({
	eventKey: archiveKey,
	organizers: z
		.array(z.object({ personKey: archiveKey, role: z.enum(ORGANIZER_ROLES) }))
		.min(1)
		.max(20),
});

export const organizerArchiveSchema = z
	.object({
		people: z
			.array(archivedPersonSchema, NO_LISTS_MESSAGE)
			.max(400, "Filen har over 400 personer."),
		events: z
			.array(archivedEventOrganizersSchema, NO_LISTS_MESSAGE)
			.max(1000, "Filen har over 1000 arrangementer."),
	})
	.refine(({ people }) => new Set(people.map(({ key }) => key)).size === people.length, {
		message: "Samme person står flere ganger i filen.",
	})
	.refine(({ events }) => new Set(events.map(({ eventKey }) => eventKey)).size === events.length, {
		message: "Samme arrangement står flere ganger i filen.",
	})
	.refine(
		({ people, events }) => {
			const keys = new Set(people.map(({ key }) => key));
			return events.every(({ organizers }) =>
				organizers.every(({ personKey }) => keys.has(personKey)),
			);
		},
		{ message: "Et arrangement viser til en person som ikke står i filen." },
	);

export type ArchivedPerson = z.infer<typeof archivedPersonSchema>;
export type OrganizerArchive = z.infer<typeof organizerArchiveSchema>;
