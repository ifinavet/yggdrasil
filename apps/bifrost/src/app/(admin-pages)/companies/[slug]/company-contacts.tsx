"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { companyContactSchema } from "@workspace/shared/companies/contact";
import { convexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EntryForm } from "@/components/organization/entry-form";
import { TextField } from "@/components/organization/internals/text-field";

type Contact = FunctionReturnType<typeof api.companies.contacts.list>[number];

const LINK = "block w-fit max-w-full wrap-anywhere text-primary hover:underline";

export function CompanyContacts({ companyId }: Readonly<{ companyId: Id<"companies"> }>) {
	const contacts = useQuery(api.companies.contacts.list, { companyId });
	const removeContact = useMutation(api.companies.contacts.remove);
	const undoableDelete = useUndoableDelete();
	const [editing, setEditing] = useState<Contact["_id"] | "new" | null>(null);
	const close = () => setEditing(null);

	const remove = ({ _id, name }: Contact) =>
		undoableDelete(`${name} er slettet`, () => removeContact({ contactId: _id })).catch((error) =>
			toast.error(convexErrorMessage(error, "Kunne ikke slette kontaktpersonen.")),
		);

	return (
		<section aria-labelledby="company-contacts-heading" className="mt-8 grid grid-cols-1 gap-3">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 id="company-contacts-heading" className="text-xl font-semibold">
					Kontaktpersoner
				</h2>
				<Button type="button" variant="outline" onClick={() => setEditing("new")}>
					<Plus aria-hidden />
					Legg til
				</Button>
			</div>
			{(editing === "new" || (contacts && contacts.length > 0)) && (
				<ul className="divide-y rounded-lg border bg-card">
					{editing === "new" && (
						<li className="p-4">
							<ContactForm companyId={companyId} onClose={close} />
						</li>
					)}
					{contacts?.map((contact) =>
						contact._id === editing ? (
							<li key={contact._id} className="p-4">
								<ContactForm companyId={companyId} contact={contact} onClose={close} />
							</li>
						) : (
							<li key={contact._id} className="flex items-start justify-between gap-4 p-4">
								<div className="min-w-0 text-sm">
									<p className="text-base font-medium wrap-anywhere">{contact.name}</p>
									{contact.email && (
										<a href={`mailto:${contact.email}`} className={LINK}>
											{contact.email}
										</a>
									)}
									{contact.phone && (
										<a href={`tel:${contact.phone.replaceAll(" ", "")}`} className={LINK}>
											{contact.phone}
										</a>
									)}
								</div>
								<div className="flex shrink-0 gap-2">
									<Button
										type="button"
										variant="outline"
										size="icon"
										aria-label={`Rediger ${contact.name}`}
										onClick={() => setEditing(contact._id)}
									>
										<Pencil aria-hidden />
									</Button>
									<Button
										type="button"
										variant="outline"
										size="icon"
										aria-label={`Slett ${contact.name}`}
										onClick={() => remove(contact)}
									>
										<Trash2 aria-hidden />
									</Button>
								</div>
							</li>
						),
					)}
				</ul>
			)}
		</section>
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
				toast.error(convexErrorMessage(error, "Kunne ikke lagre kontaktpersonen."));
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
