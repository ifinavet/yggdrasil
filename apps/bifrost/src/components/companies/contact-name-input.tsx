"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { matchesSearch } from "@workspace/shared/utils";
import { SuggestInput } from "@workspace/ui/components/suggest-input";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type ComponentProps, useState } from "react";

type Contact = FunctionReturnType<typeof api.companies.contacts.list>[number];

export function ContactNameInput({
	companyId,
	value,
	onPick,
	...input
}: Readonly<{
	companyId: Id<"companies"> | undefined;
	value: string;
	onChange: (name: string) => void;
	onPick: (contact: Contact) => void;
}> &
	Pick<
		ComponentProps<typeof SuggestInput>,
		"label" | "onInputId" | "placeholder" | "maxLength" | "onKeyDown"
	>) {
	const [active, setActive] = useState(false);
	const contacts = useQuery(api.companies.contacts.list, companyId ? { companyId } : "skip") ?? [];

	return (
		<SuggestInput
			{...input}
			value={value}
			autoComplete="off"
			suggestions={contacts
				.filter(({ name, email = "" }) => matchesSearch([name, email], value))
				.map((contact) => ({
					id: contact._id,
					text: contact.name,
					detail: contact.email ?? contact.phone,
					contact,
				}))}
			active={active}
			onActiveChange={setActive}
			openOnFocus
			onPick={({ contact }) => onPick(contact)}
		/>
	);
}
