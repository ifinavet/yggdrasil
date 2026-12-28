"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { SearchSelect, type SearchSelectProps } from "@workspace/ui/components/search-select";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";

export default function InternalMemberSelect({
	value,
	onChange,
	exclude,
	onClear,
	className,
	...select
}: Readonly<{
	value: string | null;
	onChange: (userId: Id<"users">) => void;
	exclude?: ReadonlySet<string>;
	onClear?: () => void;
}> &
	Pick<
		SearchSelectProps,
		| "id"
		| "aria-labelledby"
		| "aria-describedby"
		| "aria-invalid"
		| "clearLabel"
		| "disabled"
		| "className"
	>) {
	const internalMembers = useQuery(api.users.organization.queries.getAll);

	return (
		<SearchSelect
			{...select}
			className={cn("w-full sm:w-[200px]", className)}
			items={internalMembers
				?.filter((member) => !exclude?.has(member.userId))
				.map((member) => ({ id: member.userId, label: member.fullName }))}
			value={value}
			onChange={(userId) => {
				if (userId) onChange(userId as Id<"users">);
				else onClear?.();
			}}
			placeholder="Velg et medlem..."
			searchPlaceholder="Søk etter en ansvarlig..."
			emptyText="Fant ingen ansvarlige(er)."
		/>
	);
}
