"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import {
	CONFIRM_EMAIL_COMPANY,
	CONFIRM_EMAIL_DEFAULTS,
	CONFIRM_EMAIL_LIMITS,
	createConfirmEmail,
} from "@workspace/shared/semester/confirm-email";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { FieldError } from "@workspace/ui/components/field";
import { TextareaField, TextField } from "@workspace/ui/components/form-fields";
import { useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

const PREVIEW_COMPANY = "FJORDKODE AS";

const schema = z.object({
	subject: z
		.string()
		.trim()
		.min(1, "Skriv et emne.")
		.max(CONFIRM_EMAIL_LIMITS.subject, `Emnet kan ha høyst ${CONFIRM_EMAIL_LIMITS.subject} tegn.`),
	text: z
		.string()
		.trim()
		.min(1, "Skriv en tekst.")
		.max(CONFIRM_EMAIL_LIMITS.text, `Teksten kan ha høyst ${CONFIRM_EMAIL_LIMITS.text} tegn.`),
});

function getOverrideValue(value: string, fallback: string): string {
	return value.trim() === fallback ? "" : value.trim();
}

export function ConfirmEmailForm({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const updateSettings = useMutation(api.semesterPlanning.semesters.mutations.updateSettings);
	const [saveError, setSaveError] = useState<string>();
	const isLocked = semester.status === "closed";
	const custom = Boolean(semester.confirmEmailSubject || semester.confirmEmailText);

	const form = useForm({
		defaultValues: {
			subject: semester.confirmEmailSubject ?? CONFIRM_EMAIL_DEFAULTS.subject,
			text: semester.confirmEmailText ?? CONFIRM_EMAIL_DEFAULTS.text,
		},
		validators: { onSubmit: schema },
		onSubmit: async ({ value, formApi }) => {
			setSaveError(undefined);
			try {
				await updateSettings({
					semesterId: semester._id,
					confirmEmailSubject: getOverrideValue(value.subject, CONFIRM_EMAIL_DEFAULTS.subject),
					confirmEmailText: getOverrideValue(value.text, CONFIRM_EMAIL_DEFAULTS.text),
				});
				formApi.reset(value);
				toast.success("Bekreftelses-e-posten er lagret.");
			} catch (error) {
				setSaveError(getConvexErrorMessage(error, "Kunne ikke lagre e-posten. Prøv igjen."));
			}
		},
	});
	const values = useSelector(form.store, (state) => state.values);
	const isDirty = useSelector(form.store, (state) => state.isDirty);
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);
	const preview = createConfirmEmail(
		{ confirmEmailSubject: values.subject, confirmEmailText: values.text },
		PREVIEW_COMPANY,
	);

	return (
		<form
			className="grid min-w-0 gap-4 lg:grid-cols-2"
			onSubmit={(event) => {
				event.preventDefault();
				void form.handleSubmit();
			}}
		>
			<fieldset disabled={isLocked} className="grid min-w-0 content-start gap-3.5">
				<div className="flex flex-wrap items-center gap-2">
					<Badge variant="secondary">{custom ? "Egen tekst" : "Standardtekst"}</Badge>
					<p className="text-xs text-muted-foreground">
						Skriv {CONFIRM_EMAIL_COMPANY} der bedriftens navn skal stå. Knappen og lenken legges til
						under teksten.
					</p>
				</div>
				<form.Field name="subject">
					{(field) => <TextField field={field} label="Emne" />}
				</form.Field>
				<form.Field name="text">
					{(field) => (
						<TextareaField
							field={field}
							label="Tekst"
							description="Tom linje gir nytt avsnitt."
							rows={9}
						/>
					)}
				</form.Field>
				<FieldError>{saveError}</FieldError>
				<div className="flex flex-wrap gap-2">
					<Button type="submit" disabled={!isDirty || isSubmitting}>
						{isSubmitting ? "Lagrer …" : "Lagre e-posten"}
					</Button>
					<Button
						type="button"
						variant="outline"
						onClick={() => {
							form.setFieldValue("subject", CONFIRM_EMAIL_DEFAULTS.subject);
							form.setFieldValue("text", CONFIRM_EMAIL_DEFAULTS.text);
						}}
					>
						Bruk standardteksten
					</Button>
				</div>
			</fieldset>

			<Box as="section" tone="muted" aria-label="Forhåndsvisning" className="min-w-0 p-4">
				<p className="text-xs text-muted-foreground">Forhåndsvisning for {PREVIEW_COMPANY}</p>
				<p className="mt-1 text-sm font-semibold">{preview.subject}</p>
				<div className="mt-3 grid gap-3 rounded-md bg-background p-4 text-sm">
					{preview.paragraphs.map((paragraph, index) => (
						<p key={`${index}-${paragraph.slice(0, 20)}`} className="whitespace-pre-line">
							{paragraph}
						</p>
					))}
					<span className="w-fit rounded-md bg-primary px-4 py-2 font-semibold text-primary-foreground">
						Bekreft søknaden
					</span>
					<p className="text-muted-foreground">
						Lenken virker i 24 timer. Virker ikke knappen, kan dere lime inn denne lenken i
						nettleseren: …
					</p>
				</div>
			</Box>
		</form>
	);
}
