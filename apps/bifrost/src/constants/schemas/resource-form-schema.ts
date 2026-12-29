import z from "zod";

export const resourceSchema = z.object({
	title: z.string().min(2, "Gi ressursen et bra navn").max(80, "Navnet er for langt, maks 80 tegn"),
	content: z.string().min(1, "Skulle vi kanskje hatt noe innhold?"),
	excerpt: z
		.string()
		.min(10, "Lag en kort beskrivelse av ressursen")
		.max(200, "Beskrivelsen kan være maks 200 tegn."),
	tag: z.string().min(1, "Velg en mappe").max(40, "Maks 40 tegn"),
	owner: z.string().max(80, "Maks 80 tegn"),
	reviewed: z.boolean(),
	favorite: z.boolean(),
	icon: z.string(),
});

export type ResourceFormValues = z.infer<typeof resourceSchema>;
