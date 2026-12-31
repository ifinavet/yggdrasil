"use client";

import { useForm } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { Button } from "@workspace/ui/components/button";
import { FieldSet } from "@workspace/ui/components/field";
import { LabeledField } from "@workspace/ui/components/form-fields";
import { SearchSelect } from "@workspace/ui/components/search-select";
import { useConvex, useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "sonner";
import { z } from "zod";

const schema = z.object({
	companyId: z.custom<Id<"companies">>(
		(value) => typeof value === "string",
		"Vennligst velg en bedrift, til å være hovedsamarbeidspartner",
	),
});

export default function UpdateMainSponsorForm({
	companyId,
	companyName: initialCompanyName,
}: Readonly<{ companyId: Id<"companies">; companyName: string }>) {
	const [companyName, setCompanyName] = useState(initialCompanyName);
	const convex = useConvex();
	const searchCompanies = async (searchQuery: string) => {
		const companies = await convex.query(api.companies.queries.searchByName, { searchQuery });
		return companies.map((company) => ({ id: company._id, label: company.name }));
	};

	const updateMainSponsor = useMutation(api.companies.mutations.updateMainSponsor);

	const form = useForm({
		defaultValues: {
			companyId: companyId || ("" as Id<"companies">),
		},
		validators: {
			onSubmit: schema,
		},
		onSubmit: ({ value }) => {
			return updateMainSponsor({ companyId: value.companyId }).catch(() => {
				toast.error("Oi! Det oppstod en feil!", {
					description: "Skulle feilen vedvare kontakt webansvarlig.",
				});
			});
		},
	});

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				e.stopPropagation();
				void form.handleSubmit();
			}}
			className="space-y-6"
		>
			<FieldSet>
				<form.Field name="companyId">
					{(field) => (
						<LabeledField
							field={field}
							label="Endre hovedsamarbeidspartner"
							description="Søk og velg en bedrift til å være hovedsamarbeidspartner."
						>
							{(control) => (
								<SearchSelect
									{...control}
									className="w-full"
									search={searchCompanies}
									value={field.state.value}
									valueLabel={companyName}
									onChange={(id, item) => {
										if (!id || !item) return;
										field.handleChange(id as Id<"companies">);
										setCompanyName(item.label);
									}}
									placeholder="Velg en bedrift..."
									searchPlaceholder="Søk eks. ifi-navet"
									emptyText="Fant ingen bedrift(er)."
								/>
							)}
						</LabeledField>
					)}
				</form.Field>
			</FieldSet>

			<Button type="submit" disabled={form.state.isSubmitting}>
				{form.state.isSubmitting ? "Oppdaterer..." : "Oppdater hovedsamarbeidspartner"}
			</Button>
		</form>
	);
}
