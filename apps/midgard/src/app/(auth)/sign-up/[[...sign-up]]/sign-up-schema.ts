import { DEGREE_TYPES, refineStudentProfile, STUDY_PROGRAMS } from "@workspace/shared/constants";
import { z } from "zod";

export const signUpFormSchema = z
	.object({
		firstName: z.string().min(1, "Fornavn er påkrevd").trim(),
		lastName: z.string().min(1, "Etternavn er påkrevd").trim(),
		email: z
			.email()
			.regex(
				/^[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)*uio\.no$|^[A-Za-z0-9._%+-]+@ifinavet\.no$/,
				"E-post må være en gyldig uio e-postadresse",
			)
			.trim(),
		password: z.string().min(8, "Passord må være minst 8 tegn"),
		confirmPassword: z.string().min(8, "Bekreft passord må være minst 8 tegn"),
		studyProgram: z.enum(STUDY_PROGRAMS),
		degree: z.enum(DEGREE_TYPES),
		year: z.number().int().min(1).max(5),
	})
	.superRefine(refineStudentProfile)
	.refine((data) => data.password === data.confirmPassword, {
		path: ["confirmPassword"],
		message: "Passordene må være like",
	});

export type SignUpFormSchema = z.infer<typeof signUpFormSchema>;

export const verifyingSchema = z.object({
	code: z.string().min(6, "Verifiseringkode må være 6 tegn"),
});
