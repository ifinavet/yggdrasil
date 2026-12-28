"use client";

import { useForm } from "@tanstack/react-form";
import { meetingPlanSchema } from "@workspace/shared/board-meetings";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { DatePicker } from "@workspace/ui/components/date-picker";
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";
import { type ReactNode, useState } from "react";

export type Plan = { date: string; time: string; room: string };

export function PlanForm({
	id,
	plan,
	submitLabel,
	submitVariant,
	onSubmit,
	children,
}: Readonly<{
	id: string;
	plan: Plan;
	submitLabel: string;
	submitVariant?: "outline";
	onSubmit: (plan: Plan) => Promise<unknown>;
	children?: ReactNode;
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
				setSaveError(convexErrorMessage(error, "Kunne ikke lagre møtet. Prøv igjen."));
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
						<Field data-invalid={!field.state.meta.isValid}>
							<FieldLabel htmlFor={`${id}-date`}>Dato</FieldLabel>
							<DatePicker
								id={`${id}-date`}
								value={field.state.value}
								onChange={field.handleChange}
								disabledDays={{ before: new Date() }}
								invalid={!field.state.meta.isValid}
							/>
							<FieldError errors={field.state.meta.errors} />
						</Field>
					)}
				</form.Field>
				<form.Field name="time">
					{(field) => (
						<Field data-invalid={!field.state.meta.isValid}>
							<FieldLabel htmlFor={`${id}-time`}>Klokkeslett</FieldLabel>
							<Input
								id={`${id}-time`}
								type="time"
								value={field.state.value}
								onChange={(event) => field.handleChange(event.target.value)}
								aria-invalid={!field.state.meta.isValid}
							/>
							<FieldError errors={field.state.meta.errors} />
						</Field>
					)}
				</form.Field>
				<form.Field name="room">
					{(field) => (
						<Field data-invalid={!field.state.meta.isValid}>
							<FieldLabel htmlFor={`${id}-room`}>Rom</FieldLabel>
							<Input
								id={`${id}-room`}
								value={field.state.value}
								onChange={(event) => field.handleChange(event.target.value)}
								aria-invalid={!field.state.meta.isValid}
							/>
							<FieldError errors={field.state.meta.errors} />
						</Field>
					)}
				</form.Field>
			</div>
			{saveError && (
				<p role="alert" className="text-sm font-medium text-destructive">
					{saveError}
				</p>
			)}
			<div className="flex flex-wrap gap-2">
				<form.Subscribe selector={(state) => state.isSubmitting}>
					{(isSubmitting) => (
						<Button type="submit" variant={submitVariant} disabled={isSubmitting}>
							{isSubmitting ? "Lagrer …" : submitLabel}
						</Button>
					)}
				</form.Subscribe>
				{children}
			</div>
		</form>
	);
}
