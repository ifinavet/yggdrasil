import { z } from "zod";
import { email, text } from "../validation";

export const MAX_COMPANY_NAME_LENGTH = 120;

export const companyInterestSchema = z.object({
	companyName: text(MAX_COMPANY_NAME_LENGTH, "Skriv navnet på bedriften."),
	email: z.string().trim().pipe(email("Skriv en gyldig e-postadresse.")),
});

export type CompanyInterest = z.infer<typeof companyInterestSchema>;
