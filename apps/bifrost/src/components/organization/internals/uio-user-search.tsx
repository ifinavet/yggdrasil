"use client";

import { api } from "@workspace/backend/convex/api";
import { isUioEmail, normalizeEmail, uioEmailSchema } from "@workspace/shared/iam";
import { SearchSelect, type SearchSelectProps } from "@workspace/ui/components/search-select";
import { useConvex } from "convex/react";
import { useRef } from "react";

export type UioUser = { email: string; firstName: string; lastName: string };

export function UioUserSearch({
	value,
	onChange,
	...select
}: Readonly<{
	value: string;
	onChange: (user: UioUser) => void;
}> &
	Pick<SearchSelectProps, "id" | "aria-labelledby" | "aria-describedby" | "aria-invalid">) {
	const convex = useConvex();
	const userByEmail = useRef(new Map<string, UioUser>()).current;

	const search = async (query: string) => {
		const users = await convex.query(api.iam.queries.searchUioUsers, { query });
		const normalizedQuery = normalizeEmail(query);
		const items = users.map((user) => {
			userByEmail.set(user.email, user);
			return {
				id: user.email,
				label: `${user.firstName} ${user.lastName}`,
				description: user.email,
			};
		});
		if (uioEmailSchema.safeParse(normalizedQuery).success && !userByEmail.has(normalizedQuery)) {
			userByEmail.set(normalizedQuery, { email: normalizedQuery, firstName: "", lastName: "" });
			items.push({
				id: normalizedQuery,
				label: normalizedQuery,
				description: "Har ikke logget inn i Bifrost ennå",
			});
		}
		return items;
	};

	return (
		<SearchSelect
			{...select}
			className="w-full"
			search={search}
			minQueryLength={2}
			value={value || null}
			valueLabel={value && isUioEmail(value) ? value : undefined}
			onChange={(id) => {
				const user = id ? userByEmail.get(id) : undefined;
				if (user) onChange(user);
			}}
			placeholder="Søk etter navn eller UiO-adresse"
			searchPlaceholder="Navn eller brukernavn@uio.no"
			emptyText="Fant ingen med UiO-bruker. Skriv hele UiO-adressen."
		/>
	);
}
