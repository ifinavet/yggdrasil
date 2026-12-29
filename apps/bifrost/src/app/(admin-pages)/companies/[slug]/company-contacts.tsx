"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { companyContactSchema } from "@workspace/shared/companies/contact";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { TextField } from "@workspace/ui/components/form-fields";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { EntryForm } from "@/components/organization/entry-form";
import { CompanyEntries, ENTRY_LINK } from "./company-entries";

type Contact = FunctionReturnType<typeof api.companies.contacts.list>[number];

export function CompanyContacts({ companyId }: Readonly<{ companyId: Id<"companies"> }>) {
	const contacts = useQuery(api.companies.contacts.list, { companyId });
	const removeContact = useMutation(api.companies.contacts.remove);

	return (
		<CompanyEntries
			title="Kontaktpersoner"
			entries={contacts}
			getName={({ name }) => name}
			renderEntry={({ name, email, phone }) => (
				<>
					<p className="text-base font-medium wrap-anywhere">{name}</p>
					{email && (
						<a href={`mailto:${email}`} className={ENTRY_LINK}>
							{email}
						</a>
					)}
					{phone && (
						<a href={`tel:${phone.replaceAll(" ", "")}`} className={ENTRY_LINK}>
							{phone}
						</a>
					)}
				</>
			)}
			renderForm={(onClose, contact) => (
				<ContactForm companyId={companyId} contact={contact} onClose={onClose} />
			)}
			remove={({ _id }) => removeContact({ contactId: _id })}
			removeErrorMessage="Kunne ikke slette kontaktpersonen."
		/>
	);
}

function ContactForm({
	companyId,
	contact,
	onClose,
}: Readonly<{ companyId: Id<"companies">; contact?: Contact; onClose: () => void }>) {
	const saveContact = useMutation(api.companies.contacts.save);
	const form = useForm({
		defaultValues: {
			name: contact?.name ?? "",
			email: contact?.email ?? "",
			phone: contact?.phone ?? "",
		},
		validators: { onSubmit: companyContactSchema },
		onSubmit: async ({ value }) => {
			try {
				await saveContact({ companyId, contactId: contact?._id, ...value });
				onClose();
			} catch (error) {
				toast.error(getConvexErrorMessage(error, "Kunne ikke lagre kontaktpersonen."));
			}
		},
	});

	return (
		<form.Subscribe selector={(state) => state.isSubmitting}>
			{(isSubmitting) => (
				<EntryForm
					title={contact ? "Rediger kontaktperson" : "Ny kontaktperson"}
					submitLabel={contact ? "Lagre" : "Legg til"}
					isSubmitting={isSubmitting}
					onSubmit={form.handleSubmit}
					onClose={onClose}
				>
					<div className="grid gap-4 sm:grid-cols-3">
						<form.Field name="name">
							{(field) => <TextField field={field} label="Navn" maxLength={100} />}
						</form.Field>
						<form.Field name="email">
							{(field) => <TextField field={field} label="E-post" type="email" />}
						</form.Field>
						<form.Field name="phone">
							{(field) => <TextField field={field} label="Telefon" type="tel" />}
						</form.Field>
					</div>
				</EntryForm>
			)}
		</form.Subscribe>
	);
}
