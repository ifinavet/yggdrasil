"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatSemesterName, TERM_LABELS } from "@workspace/shared/semester/labels";
import { MAX_SEMESTER_YEAR, MIN_SEMESTER_YEAR } from "@workspace/shared/semester/limits";
import {
	findFirstMissingTerm,
	getOsloDay,
	SEMESTER_TERMS,
	type SemesterRef,
} from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { NumberField, SelectField } from "@workspace/ui/components/form-fields";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

const createSchema = z.object({
	year: z
		.number({ error: "Oppgi et år." })
		.int("Oppgi et helt år.")
		.min(MIN_SEMESTER_YEAR, `Året må være ${MIN_SEMESTER_YEAR} eller senere.`)
		.max(MAX_SEMESTER_YEAR, `Året må være ${MAX_SEMESTER_YEAR} eller tidligere.`),
	term: z.enum(SEMESTER_TERMS),
});

export function CreateSemesterForm({
	existing,
	onCreated,
	onCancel,
}: Readonly<{
	existing: readonly SemesterRef[];
	onCreated: (semesterId: Id<"semesters">) => void;
	onCancel?: () => void;
}>) {
	const create = useMutation(api.semesterPlanning.semesters.mutations.create);
	const [saveError, setSaveError] = useState<string>();
	const [suggestedTerm] = useState(() => findFirstMissingTerm(getOsloDay(Date.now()), existing));

	const form = useForm({
		defaultValues: { year: suggestedTerm.year, term: suggestedTerm.term },
		validators: { onSubmit: createSchema },
		onSubmit: async ({ value }) => {
			setSaveError(undefined);
			try {
				const semesterId = await create({ year: value.year, term: value.term });
				toast.success(`${formatSemesterName(value.term, value.year)} er opprettet som utkast.`);
				onCreated(semesterId);
			} catch (error) {
				setSaveError(getConvexErrorMessage(error, "Kunne ikke opprette semesteret. Prøv igjen."));
			}
		},
	});

	return (
		<form
			className="grid gap-4"
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<div className="grid grid-cols-2 gap-3">
				<form.Field name="term">
					{(field) => (
						<SelectField
							field={field}
							label="Semester"
							options={SEMESTER_TERMS}
							optionLabel={(term) => TERM_LABELS[term]}
						/>
					)}
				</form.Field>
				<form.Field name="year">
					{(field) => (
						<NumberField
							field={field}
							label="År"
							inputMode="numeric"
							min={MIN_SEMESTER_YEAR}
							max={MAX_SEMESTER_YEAR}
							className="tabular-nums"
						/>
					)}
				</form.Field>
			</div>

			<p className="text-sm text-muted-foreground">
				Forslaget er det første semesteret som ikke finnes ennå. Tekst, vilkår og starttid kopieres
				fra forrige semester.
			</p>

			<FieldError>{saveError}</FieldError>

			<div className="flex flex-wrap justify-end gap-2">
				{onCancel && (
					<Button type="button" variant="outline" onClick={onCancel}>
						Avbryt
					</Button>
				)}
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<Button type="submit" disabled={isSubmitting}>
							{isSubmitting ? "Oppretter …" : "Opprett semester"}
						</Button>
					)}
				</form.Subscribe>
			</div>
		</form>
	);
}
