"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { isClockTime, isIsoDate } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { DateField, TextField } from "@workspace/ui/components/form-fields";
import { Switch } from "@workspace/ui/components/switch";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { TermsFileField } from "./terms-file-field";

const optionalDay = z.string().refine((value) => value === "" || isIsoDate(value), "Velg en dato.");

function buildSettingsSchema(semester: Doc<"semesters">) {
	return z
		.object({
			applicationDeadline: optionalDay,
			hardDeadline: z.boolean(),
			defaultEventStartTime: z
				.string()
				.refine((value) => value === "" || isClockTime(value), "Skriv et klokkeslett, som 16:15."),
		})
		.superRefine((value, ctx) => {
			if (value.applicationDeadline === "" && semester.applicationDeadline !== undefined) {
				ctx.addIssue({
					code: "custom",
					path: ["applicationDeadline"],
					message: "Søknadsfristen kan endres, men ikke fjernes.",
				});
			}
		});
}

export function SemesterSettingsForm({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const updateSettings = useMutation(api.semesterPlanning.semesters.mutations.updateSettings);
	const [saveError, setSaveError] = useState<string>();
	const locked = semester.status === "closed";

	const form = useForm({
		defaultValues: {
			applicationDeadline: semester.applicationDeadline ?? "",
			hardDeadline: semester.hardDeadline ?? false,
			defaultEventStartTime: semester.defaultEventStartTime ?? "",
		},
		validators: { onSubmit: buildSettingsSchema(semester) },
		onSubmit: async ({ value, formApi }) => {
			setSaveError(undefined);
			try {
				await updateSettings({
					semesterId: semester._id,
					...(value.applicationDeadline ? { applicationDeadline: value.applicationDeadline } : {}),
					hardDeadline: value.hardDeadline,
					defaultEventStartTime: value.defaultEventStartTime,
				});
				formApi.reset(value);
				toast.success("Innstillingene er lagret.");
			} catch (error) {
				setSaveError(getConvexErrorMessage(error, "Kunne ikke lagre innstillingene. Prøv igjen."));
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
			<fieldset disabled={locked} className="grid min-w-0 gap-3.5">
				<form.Field name="applicationDeadline">
					{(field) => <DateField field={field} label="Søknadsfrist" disabled={locked} />}
				</form.Field>

				<form.Field name="hardDeadline">
					{(field) => (
						<Box tone="plain" className="flex items-center justify-between gap-3 p-3">
							<div className="min-w-0">
								<p id="semester-hard-deadline-label" className="text-sm font-medium">
									Absolutt frist
								</p>
								<p className="text-xs text-muted-foreground">
									{field.state.value
										? "Skjemaet på Hugin stenger etter fristen."
										: "Sene søknader tas inn til dere stenger for søknader."}
								</p>
							</div>
							<Switch
								checked={field.state.value}
								aria-labelledby="semester-hard-deadline-label"
								disabled={locked}
								onCheckedChange={field.handleChange}
							/>
						</Box>
					)}
				</form.Field>

				<form.Field name="defaultEventStartTime">
					{(field) => (
						<TextField
							field={field}
							label="Starttid for arrangementer"
							type="time"
							lang="nb"
							className="w-fit appearance-none bg-background tabular-nums [&::-webkit-calendar-picker-indicator]:hidden [&::-webkit-calendar-picker-indicator]:appearance-none"
						/>
					)}
				</form.Field>

				<TermsFileField semester={semester} locked={locked} />
			</fieldset>

			<FieldError>{saveError}</FieldError>

			{locked ? (
				<p className="text-sm text-muted-foreground">
					Semesteret er stengt. Lås det opp for å endre innstillingene.
				</p>
			) : (
				<form.Subscribe selector={(state) => [state.isSubmitting, state.isDirty] as const}>
					{([isSubmitting, isDirty]) => (
						<Button type="submit" disabled={isSubmitting || !isDirty} className="w-full sm:w-fit">
							{isSubmitting ? "Lagrer …" : "Lagre innstillinger"}
						</Button>
					)}
				</form.Subscribe>
			)}
		</form>
	);
}
