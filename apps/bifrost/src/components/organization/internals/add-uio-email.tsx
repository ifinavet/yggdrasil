"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { uioEmailSchema } from "@workspace/shared/iam";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Field } from "@workspace/ui/components/field";
import { FormFieldError, isFieldInvalid } from "@workspace/ui/components/form-fields";
import { useMutation } from "convex/react";
import { Check, X } from "lucide-react";
import { useId } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { UioUserSearch } from "./uio-user-search";

const schema = z.object({ uioEmail: uioEmailSchema });

export function AddUioEmail({
	memberId,
	onClose,
}: Readonly<{ memberId: Id<"internals">; onClose: () => void }>) {
	const labelId = useId();
	const addUioEmail = useMutation(api.iam.mutations.addUioEmail);
	const form = useForm({
		defaultValues: { uioEmail: "" },
		validators: { onSubmit: schema },
		onSubmit: async ({ value }) => {
			try {
				await addUioEmail({ internalId: memberId, uioEmail: value.uioEmail });
				onClose();
			} catch (error) {
				toast.error("Kunne ikke legge til UiO-adressen", {
					description: getConvexErrorMessage(error, "Prøv igjen om litt."),
				});
			}
		},
	});

	return (
		<form
			noValidate
			className="flex min-w-0 flex-1 items-start gap-1"
			onSubmit={(event) => {
				event.preventDefault();
				event.stopPropagation();
				void form.handleSubmit();
			}}
		>
			<form.Field name="uioEmail">
				{(field) => {
					const isInvalid = isFieldInvalid(field);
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
							<FormFieldError field={field} />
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
