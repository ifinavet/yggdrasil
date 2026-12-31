"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { DEGREE_TYPES, refineStudentProfile, STUDY_PROGRAMS } from "@workspace/shared/constants";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { FieldGroup, FieldSet } from "@workspace/ui/components/field";
import { TextField } from "@workspace/ui/components/form-fields";
import { StudentProfileFields } from "@workspace/ui/components/student-profile-fields";
import { type Preloaded, useMutation, usePreloadedQuery } from "convex/react";
import { toast } from "sonner";
import { z } from "zod";

const formSchema = z
	.object({
		firstName: z.string().min(2, "Studenten må ha et fornavn"),
		lastName: z.string().min(2, "Studenten må ha et etternavn"),
		email: z.email("Studenten må ha en gyldig e-postadresse"),
		studyProgram: z.enum(STUDY_PROGRAMS, "Studenten må ha et studieprogram"),
		year: z.number().min(1, "Studenten må gå hvertfall 1. året"),
		degree: z.enum(DEGREE_TYPES, "Studenten må ha en gyldig grad"),
	})
	.superRefine(refineStudentProfile);

export default function UpdateStudentForm({
	preloadedStudent,
}: Readonly<{
	preloadedStudent: Preloaded<typeof api.users.students.queries.getById>;
}>) {
	const student = usePreloadedQuery(preloadedStudent);

	const updateStudent = useMutation(api.users.students.mutations.update);

	const form = useForm({
		defaultValues: {
			firstName: student.firstName,
			lastName: student.lastName,
			year: student.year,
			email: student.email,
			studyProgram: student.studyProgram as (typeof STUDY_PROGRAMS)[number],
			degree: student.degree,
		},
		validators: {
			onSubmit: formSchema,
		},
		onSubmit: ({ value }) => {
			return updateStudent({
				id: student.id,
				year: value.year,
				studyProgram: value.studyProgram,
				degree: value.degree,
			})
				.then(() => {
					toast.success("Student updated successfully");
				})
				.catch((error) => {
					toast.error(getConvexErrorMessage(error));
				});
		},
	});

	return (
		<form
			className="max-w-5xl space-y-8"
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<FieldSet>
				<FieldGroup className="grid grid-cols-1 gap-4 md:grid-cols-2">
					<form.Field name="firstName">
						{(field) => <TextField field={field} label="Fornavn" placeholder="Ola" disabled />}
					</form.Field>

					<form.Field name="lastName">
						{(field) => (
							<TextField field={field} label="Etternavn" placeholder="Nordmann" disabled />
						)}
					</form.Field>
				</FieldGroup>

				<form.Field name="email">
					{(field) => (
						<TextField field={field} label="E-post" placeholder="eks. olanord@uio.no" disabled />
					)}
				</form.Field>

				<form.Field name="studyProgram">
					{(studyProgram) => (
						<form.Field name="degree">
							{(degree) => (
								<form.Field name="year">
									{(year) => (
										<StudentProfileFields studyProgram={studyProgram} degree={degree} year={year} />
									)}
								</form.Field>
							)}
						</form.Field>
					)}
				</form.Field>
			</FieldSet>

			<Button type="submit" className="mt-4" disabled={form.state.isSubmitting}>
				{form.state.isSubmitting ? "Oppdaterer..." : "Oppdater"}
			</Button>
		</form>
	);
}
