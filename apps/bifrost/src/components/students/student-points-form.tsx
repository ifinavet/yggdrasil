"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { Field, FieldLabel, FieldSet } from "@workspace/ui/components/field";
import { FormFieldError, TextField } from "@workspace/ui/components/form-fields";
import { Label } from "@workspace/ui/components/label";
import { RadioGroup, RadioGroupItem } from "@workspace/ui/components/radio-group";
import { useMutation } from "convex/react";
import { usePostHog } from "posthog-js/react";
import { toast } from "sonner";
import z from "zod";

const pointsSchema = z.object({
	severity: z.number().min(1).max(3),
	reason: z
		.string()
		.min(
			1,
			"Vennligst oppgi en begrunnelse. Det er viktig at vi informerer studenten om hvorfor prikken(e) ble gitt.",
		),
});

const SEVERITIES = [
	{
		value: "1",
		title: "1 prikk",
		description: "Mindre forseelser, gis automatisk ved sen avmelding.",
	},
	{ value: "2", title: "2 prikker", description: "Større brudd på retningslinjer" },
	{ value: "3", title: "3 prikker", description: "Alvorlige brudd, vil medføre påmeldingsnekt." },
];

export default function StudentPointsForm({
	student_id,
	onClose,
}: Readonly<{
	student_id: Id<"students">;
	onClose: () => void;
}>) {
	const posthog = usePostHog();
	const giveStudentPoints = useMutation(api.points.mutations.giveManualPoints);

	const form = useForm({
		defaultValues: {
			severity: 1,
			reason: "",
		},
		validators: {
			onSubmit: pointsSchema,
		},
		onSubmit: ({ value }) => {
			return giveStudentPoints({
				id: student_id,
				reason: value.reason,
				severity: value.severity,
			})
				.then(() => {
					toast.success("Prikken(e) ble vellykket gitt");

					posthog.capture("bifrost-student_points_given", {
						student_id: student_id,
						reason: value.reason,
						severity: value.severity,
					});

					onClose();
				})
				.catch(() => {
					toast.error("Noe gikk galt. Vennligst prøv igjen senere.");
				});
		},
	});

	return (
		<form
			className="space-y-8"
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<FieldSet>
				<form.Field name="reason">
					{(field) => (
						<TextField
							field={field}
							label="Begrunnelse"
							description="Beskriv hvorfor studenten har fått prikken(e). Denne beskrivelsen vil være synlig for studenten."
						/>
					)}
				</form.Field>

				<form.Field name="severity">
					{(field) => (
						<Field>
							<FieldLabel>Velg antall prikker</FieldLabel>
							<RadioGroup
								value={field.state.value.toString()}
								onValueChange={(e) => field.handleChange(Number.parseInt(e, 10))}
								defaultValue="1"
								className="grid grid-cols-1 gap-4 md:grid-cols-3"
							>
								{SEVERITIES.map(({ value, title, description }) => (
									<Label
										key={value}
										htmlFor={value}
										className="flex h-full cursor-pointer items-start gap-3 rounded-lg border p-3 has-data-[state=checked]:border-ring has-data-[state=checked]:bg-primary/5"
									>
										<RadioGroupItem
											value={value}
											id={value}
											className="data-[state=checked]:border-primary"
										/>
										<div className="grid gap-1 font-normal">
											<div className="font-medium">{title}</div>
											<div className="pr-2 text-xs leading-snug text-balance text-muted-foreground">
												{description}
											</div>
										</div>
									</Label>
								))}
							</RadioGroup>
							<FormFieldError field={field} />
						</Field>
					)}
				</form.Field>
			</FieldSet>

			<div className="flex flex-wrap justify-end gap-2">
				<Button type="button" variant="outline" onClick={onClose}>
					Avbryt
				</Button>
				<form.Subscribe selector={({ isSubmitting }) => isSubmitting}>
					{(isSubmitting) => (
						<Button type="submit" disabled={isSubmitting}>
							{isSubmitting ? "Sender …" : "Gi prikker"}
						</Button>
					)}
				</form.Subscribe>
			</div>
		</form>
	);
}
