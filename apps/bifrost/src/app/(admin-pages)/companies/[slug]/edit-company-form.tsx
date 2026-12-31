"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation, useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import CompanyForm from "@/components/companies/companies-form/company-form";
import { CompanyFormSkeleton } from "@/components/companies/companies-form/company-form-skeleton";
import type { CompanyFormValues } from "@/constants/schemas/companies-form-schema";
import { notifySave, showSaveError } from "@/lib/save-feedback";
import { CompanyBilling } from "./company-billing";
import { CompanyContacts } from "./company-contacts";
import { CompanyHistory } from "./company-history";

export default function EditCompanyForm({
	company_id,
}: Readonly<{
	readonly company_id: Id<"companies">;
}>) {
	const company = useQuery(api.companies.queries.getById, { id: company_id });

	const router = useRouter();

	const updateCompany = useMutation(api.companies.mutations.update);
	const handleSubmit = (values: CompanyFormValues) =>
		notifySave(
			updateCompany({
				id: company_id,
				orgNumber: Number.parseInt(values.orgNumber, 10),
				name: values.name,
				description: values.description,
				logo: values.image as Id<"companyLogos">,
			}),
			{
				title: "Bedriften ble oppdatert!",
				description: "Bedrift oppdatert",
				onSuccess: () => router.push("/companies"),
			},
		);

	const deleteCompany = useMutation(api.companies.mutations.remove);
	const undoableDelete = useUndoableDelete();

	if (!company) {
		return <CompanyFormSkeleton />;
	}

	const handleDelete = () =>
		undoableDelete(`${company.name} er slettet`, () => deleteCompany({ id: company_id }))
			.then(() => router.push("/companies"))
			.catch(showSaveError);

	const defaultValues: CompanyFormValues = {
		name: company.name,
		description: company.description,
		orgNumber: company.orgNumber.toString(),
		image: company.logo,
	};

	return (
		<>
			<CompanyForm
				defaultValues={defaultValues}
				onPrimarySubmitAction={handleSubmit}
				onSecondarySubmitAction={handleDelete}
			/>
			<CompanyContacts companyId={company_id} />
			<CompanyBilling companyId={company_id} />
			<CompanyHistory companyId={company_id} />
		</>
	);
}
