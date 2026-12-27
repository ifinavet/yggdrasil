"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { uioEmailSchema } from "@workspace/shared/iam";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Field, FieldError } from "@workspace/ui/components/field";
import { useMutation } from "convex/react";
import { Check, X } from "lucide-react";
import { useId } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { UioUserSearch } from "./uio-user-search";

const schema = z.object({ uioEmail: uioEmailSchema });

export function AddUioEmail({
	internalId,
	onClose,
}: Readonly<{ internalId: Id<"internals">; onClose: () => void }>) {
	const labelId = useId();
	const addUioEmail = useMutation(api.iam.mutations.addUioEmail);
	const form = useForm({
		defaultValues: { uioEmail: "" },
		validators: { onSubmit: schema },
		onSubmit: async ({ value }) => {
			try {
				await addUioEmail({ internalId, uioEmail: value.uioEmail });
				onClose();
			} catch (error) {
				toast.error("Kunne ikke legge til UiO-adressen", {
					description: convexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});

	return (
		<form
			noValidate
			data-field-editor
			className="flex min-w-0 flex-1 items-start gap-1"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				form.handleSubmit();
			}}
		>
			<form.Field name="uioEmail">
				{(field) => {
					const isInvalid = field.state.meta.isTouched && !field.state.meta.isValid;
					return (
						<Field data-invalid={isInvalid} className="min-w-0 flex-1 gap-1">
							<span id={labelId} className="sr-only">
								UiO-adresse
							</span>
							<UioUserSearch
								aria-labelledby={labelId}
								aria-invalid={isInvalid}
								value={field.state.value}
								onChange={(user) => field.handleChange(user.email)}
							/>
							{isInvalid && <FieldError errors={field.state.meta.errors} />}
						</Field>
					);
				}}
			</form.Field>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<Button
						type="submit"
						size="icon-lg"
						disabled={isSubmitting}
						aria-label="Legg til UiO-adresse"
					>
						<Check aria-hidden />
					</Button>
				)}
			</form.Subscribe>
			<Button type="button" size="icon-lg" variant="ghost" aria-label="Avbryt" onClick={onClose}>
				<X aria-hidden />
			</Button>
		</form>
	);
}
