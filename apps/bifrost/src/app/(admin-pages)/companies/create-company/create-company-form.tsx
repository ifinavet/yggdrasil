"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { useMutation } from "convex/react";
import { useRouter } from "next/navigation";
import CompanyForm from "@/components/companies/companies-form/company-form";
import type { CompanyDraft } from "@/components/companies/company-draft";
import type { CompanyFormValues } from "@/constants/schemas/companies-form-schema";
import { notifySave } from "@/lib/save-feedback";

export default function CreateCompanyForm({ draft }: Readonly<{ draft: CompanyDraft }>) {
	const defaultValues: CompanyFormValues = {
		name: draft.name,
		description: "",
		orgNumber: draft.orgNumber,
		image: "",
	};

	const router = useRouter();

	const createCompany = useMutation(api.companies.mutations.create);
	const handleSubmit = async (values: CompanyFormValues) => {
		await notifySave(
			createCompany({
				orgNumber: Number.parseInt(values.orgNumber, 10),
				name: values.name,
				description: values.description,
				logo: values.image as Id<"companyLogos">,
			}),
			{
				title: "Bedriften ble lagt til!",
				description: "Bedrift opprettet",
				onSuccess: () => router.push("/companies"),
			},
		);
	};

	return <CompanyForm defaultValues={defaultValues} onPrimarySubmitAction={handleSubmit} />;
}
