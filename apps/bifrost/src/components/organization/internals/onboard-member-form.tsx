"use client";

import { useForm, useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { buildOnboardingSchema, suggestWorkspaceEmail } from "@workspace/shared/iam";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { LabeledField, TextField } from "@workspace/ui/components/form-fields";
import { useMutation } from "convex/react";
import { useMemo } from "react";
import { toast } from "sonner";
import { EntryForm } from "../entry-form";
import type { OnboardingPrefill } from "./access/access-status";
import { NameField } from "./name-choice";
import { type UioUser, UioUserSearch } from "./uio-user-search";

export function OnboardMemberForm({
	prefill,
	domain,
	onClose,
	className,
}: Readonly<{
	prefill?: OnboardingPrefill;
	domain: string | null;
	onClose: () => void;
	className?: string;
}>) {
	const startOnboarding = useMutation(api.iam.mutations.startOnboarding);
	const schema = useMemo(() => buildOnboardingSchema(domain), [domain]);

	const form = useForm({
		defaultValues: {
			firstName: "",
			lastName: "",
			uioEmail: "",
			workspaceEmail: "",
			group: "",
			...prefill,
		},
		validators: { onSubmit: schema },
		onSubmit: async ({ value }) => {
			try {
				const { activated } = await startOnboarding(schema.parse(value));
				toast.success(`${value.firstName.trim()} er lagt til`, {
					description: activated
						? "Personen hadde allerede bruker i Bifrost og er intern nå."
						: `Innlogging og Slack-invitasjon sendes til ${value.uioEmail.trim()}.`,
				});
				onClose();
			} catch (error) {
				toast.error("Kunne ikke legge til personen", {
					description: getConvexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);

	const suggestWorkspace = () => {
		if (!domain || prefill?.workspaceEmail || form.getFieldMeta("workspaceEmail")?.isDirty) return;
		const { firstName, lastName } = form.state.values;
		form.setFieldValue("workspaceEmail", suggestWorkspaceEmail(firstName, lastName, domain), {
			dontUpdateMeta: true,
		});
	};

	const pickUioUser = (user: UioUser) => {
		form.setFieldValue("uioEmail", user.email);
		if (user.firstName && !form.state.values.firstName.trim())
			form.setFieldValue("firstName", user.firstName);
		if (user.lastName && !form.state.values.lastName.trim())
			form.setFieldValue("lastName", user.lastName);
		suggestWorkspace();
	};

	return (
		<EntryForm
			title="Nytt medlem"
			description="Bifrost lager Google-kontoen og sender innlogging og Slack-invitasjon til UiO-adressen. Personen blir intern første gang de logger inn."
			isSubmitting={isSubmitting}
			onSubmit={form.handleSubmit}
			onClose={onClose}
			className={className}
		>
			<div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
				<form.Field name="uioEmail">
					{(field) => (
						<LabeledField field={field} label="UiO-e-post">
							{(control) => (
								<UioUserSearch {...control} value={field.state.value} onChange={pickUioUser} />
							)}
						</LabeledField>
					)}
				</form.Field>
				<form.Field name="firstName" listeners={{ onChange: suggestWorkspace }}>
					{(field) => <TextField field={field} label="Fornavn" />}
				</form.Field>
				<form.Field name="lastName" listeners={{ onChange: suggestWorkspace }}>
					{(field) => <TextField field={field} label="Etternavn" />}
				</form.Field>
				<form.Field name="workspaceEmail">
					{(field) => (
						<TextField
							field={field}
							label="Navet-e-post"
							type="email"
							placeholder={domain ? `fornavn.etternavn@${domain}` : undefined}
						/>
					)}
				</form.Field>
				<form.Field name="group">{(field) => <NameField list="group" field={field} />}</form.Field>
			</div>
		</EntryForm>
	);
}
