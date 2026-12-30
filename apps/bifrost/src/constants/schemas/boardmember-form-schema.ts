import { ACCESS_RIGHTS } from "@workspace/shared/constants";
import { termEndSchema } from "@workspace/shared/organization/term";
import z from "zod";

export const boardMemberSchema = z.object({
	userId: z.string().min(1, "Velg et medlem."),
	position: z.string().min(1, "Velg et verv."),
	group: z.string().trim().min(2, "Skriv hvilken gruppe.").max(100, "Høyst 100 tegn."),
	role: z.enum(ACCESS_RIGHTS),
	termEndsOn: termEndSchema,
});

export type BoardMemberFormValues = z.infer<typeof boardMemberSchema>;
