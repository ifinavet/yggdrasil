"use client";

import { useForm, useStore } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import { onboardingSchema, suggestWorkspaceEmail } from "@workspace/shared/iam";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field";
import { useMutation } from "convex/react";
import { useId, useMemo } from "react";
import { toast } from "sonner";
import { EntryForm } from "../entry-form";
import type { OnboardingPrefill } from "./access/access-status";
import { TextField } from "./text-field";
import { type UioUser, UioUserSearch } from "./uio-user-search";

export function OnboardMemberForm({
	prefill,
	domain,
	groups,
	onClose,
	className,
}: Readonly<{
	prefill?: OnboardingPrefill;
	domain: string | null;
	groups: readonly string[];
	onClose: () => void;
	className?: string;
}>) {
	const uioLabelId = useId();
	const startOnboarding = useMutation(api.iam.mutations.startOnboarding);
	const schema = useMemo(() => onboardingSchema(domain), [domain]);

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
					description: convexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});
	const isSubmitting = useStore(form.store, (state) => state.isSubmitting);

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
					{(field) => {
						const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
						return (
							<Field data-invalid={isInvalid} className="gap-2">
								<FieldLabel id={uioLabelId}>UiO-e-post</FieldLabel>
								<UioUserSearch
									aria-labelledby={uioLabelId}
									aria-invalid={isInvalid}
									value={field.state.value}
									onChange={pickUioUser}
								/>
								{isInvalid && <FieldError errors={field.state.meta.errors} />}
							</Field>
						);
					}}
				</form.Field>
				<form.Field name="firstName">
					{(field) => <TextField field={field} label="Fornavn" onValueChange={suggestWorkspace} />}
				</form.Field>
				<form.Field name="lastName">
					{(field) => (
						<TextField field={field} label="Etternavn" onValueChange={suggestWorkspace} />
					)}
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
				<form.Field name="group">
					{(field) => (
						<TextField
							field={field}
							label="Gruppe"
							suggestions={groups}
							placeholder="f.eks. Webgruppen"
						/>
					)}
				</form.Field>
			</div>
		</EntryForm>
	);
}
