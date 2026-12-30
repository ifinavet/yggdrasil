"use client";

import { api } from "@workspace/backend/convex/api";
import { type FormField, LabeledField } from "@workspace/ui/components/form-fields";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useQuery } from "convex/react";

export type SelectedCompany = {
	readonly name: string;
	readonly id: string;
};

export default function CompanySelectField({
	field,
}: Readonly<{ field: FormField<SelectedCompany> }>) {
	const companies = useQuery(api.companies.queries.getAll);
	const { id, name } = field.state.value;

	return (
		<LabeledField field={field} label="Velg arrangerende bedrift">
			{(control) => (
				<SearchSelect
					{...control}
					items={companies?.map((company) => ({ id: company._id, label: company.name }))}
					value={id}
					valueLabel={name || undefined}
					onChange={(companyId, item) => {
						if (companyId && item) field.handleChange({ id: companyId, name: item.label });
					}}
					placeholder="Velg en bedrift..."
					searchPlaceholder="Søk etter bedrift..."
					emptyText="Fant ingen bedrift(er)."
				/>
			)}
		</LabeledField>
	);
}
