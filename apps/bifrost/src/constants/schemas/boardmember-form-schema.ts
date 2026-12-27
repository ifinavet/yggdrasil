import { ACCESS_RIGHTS } from "@workspace/shared/constants";
import { termEndSchema } from "@workspace/shared/organization/term";
import z from "zod";

export const boardMemberSchema = z.object({
	userId: z.string().min(1, "Velg et medlem."),
	position: z.string().trim().min(2, "Skriv hva vervet heter.").max(100, "Høyst 100 tegn."),
	group: z.string().trim().min(2, "Skriv hvilken gruppe.").max(100, "Høyst 100 tegn."),
	positionEmail: z
		.string()
		.trim()
		.refine(
			(email) => !email || z.email().safeParse(email).success,
			"Skriv en gyldig e-postadresse.",
		),
	role: z.enum(ACCESS_RIGHTS),
	termEndsOn: termEndSchema,
});

export type BoardMemberFormValues = z.infer<typeof boardMemberSchema>;
