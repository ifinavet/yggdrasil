"use client";

import { useForm } from "@tanstack/react-form";
import { meetingPlanSchema } from "@workspace/shared/board-meetings";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { DateField, TextField } from "@workspace/ui/components/form-fields";
import { useState } from "react";

export type MeetingPlan = { date: string; time: string; room: string };

export function PlanForm({
	plan,
	submitLabel,
	onSubmit,
}: Readonly<{
	plan: MeetingPlan;
	submitLabel: string;
	onSubmit: (plan: MeetingPlan) => Promise<unknown>;
}>) {
	const [saveError, setSaveError] = useState<string>();
	const form = useForm({
		defaultValues: plan,
		validators: { onSubmit: meetingPlanSchema },
		onSubmit: async ({ value }) => {
			setSaveError(undefined);
			try {
				await onSubmit(value);
			} catch (error) {
				setSaveError(getConvexErrorMessage(error, "Kunne ikke lagre møtet. Prøv igjen."));
			}
		},
	});

	return (
		<form
			className="grid gap-3"
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<div className="grid gap-3 sm:grid-cols-3">
				<form.Field name="date">
					{(field) => (
						<DateField field={field} label="Dato" disabledDays={{ before: new Date() }} />
					)}
				</form.Field>
				<form.Field name="time">
					{(field) => <TextField field={field} label="Klokkeslett" type="time" />}
				</form.Field>
				<form.Field name="room">{(field) => <TextField field={field} label="Rom" />}</form.Field>
			</div>
			<FieldError>{saveError}</FieldError>
			<div>
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<Button type="submit" disabled={isSubmitting}>
							{isSubmitting ? "Lagrer …" : submitLabel}
						</Button>
					)}
				</form.Subscribe>
			</div>
		</form>
	);
}
