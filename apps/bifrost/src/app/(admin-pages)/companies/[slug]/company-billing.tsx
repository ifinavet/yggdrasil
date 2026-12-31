"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { billingAddressSchema } from "@workspace/shared/companies/billing-address";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { TextField } from "@workspace/ui/components/form-fields";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { EntryForm } from "@/components/organization/entry-form";
import { CompanyEntries, ENTRY_LINK } from "./company-entries";

type BillingAddress = FunctionReturnType<typeof api.companies.billingAddresses.list>[number];

export function CompanyBilling({ companyId }: Readonly<{ companyId: Id<"companies"> }>) {
	const billingAddresses = useQuery(api.companies.billingAddresses.list, { companyId });
	const removeAddress = useMutation(api.companies.billingAddresses.remove);

	return (
		<CompanyEntries
			title="Fakturaadresser"
			entries={billingAddresses}
			getName={({ address }) => address}
			renderEntry={({ address, email }) => (
				<>
					<p className="text-base font-medium wrap-anywhere whitespace-pre-line">{address}</p>
					<a href={`mailto:${email}`} className={ENTRY_LINK}>
						{email}
					</a>
				</>
			)}
			renderForm={(onClose, address) => (
				<AddressForm companyId={companyId} saved={address} onClose={onClose} />
			)}
			remove={({ _id }) => removeAddress({ addressId: _id })}
			removeErrorMessage="Kunne ikke slette fakturaadressen."
		/>
	);
}

function AddressForm({
	companyId,
	saved,
	onClose,
}: Readonly<{ companyId: Id<"companies">; saved?: BillingAddress; onClose: () => void }>) {
	const saveAddress = useMutation(api.companies.billingAddresses.save);
	const form = useForm({
		defaultValues: { address: saved?.address ?? "", email: saved?.email ?? "" },
		validators: { onSubmit: billingAddressSchema },
		onSubmit: async ({ value }) => {
			try {
				await saveAddress({ companyId, addressId: saved?._id, ...value });
				onClose();
			} catch (error) {
				toast.error(getConvexErrorMessage(error, "Kunne ikke lagre fakturaadressen."));
			}
		},
	});

	return (
		<form.Subscribe selector={(state) => state.isSubmitting}>
			{(isSubmitting) => (
				<EntryForm
					title={saved ? "Rediger fakturaadresse" : "Ny fakturaadresse"}
					submitLabel={saved ? "Lagre" : "Legg til"}
					isSubmitting={isSubmitting}
					onSubmit={form.handleSubmit}
					onClose={onClose}
				>
					<div className="grid gap-4 sm:grid-cols-2">
						<form.Field name="address">
							{(field) => <TextField field={field} label="Fakturaadresse" maxLength={300} />}
						</form.Field>
						<form.Field name="email">
							{(field) => <TextField field={field} label="Fakturaepost" type="email" />}
						</form.Field>
					</div>
				</EntryForm>
			)}
		</form.Subscribe>
	);
}
