import { refineStudentProfile } from "@workspace/shared/constants";
import { z } from "zod";
import { studySchema } from "@/components/profile/study-fields";

export const signUpFormSchema = studySchema
	.extend({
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
	})
	.superRefine(refineStudentProfile)
	.refine((data) => data.password === data.confirmPassword, {
		path: ["confirmPassword"],
		message: "Passordene må være like",
	});

export type SignUpFormSchema = z.infer<typeof signUpFormSchema>;

export const verificationSchema = z.object({
	code: z.string().min(6, "Verifiseringkode må være 6 tegn"),
});
