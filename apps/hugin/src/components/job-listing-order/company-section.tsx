"use client";

import { useSelector } from "@tanstack/react-form";
import {
	type CompanyOption,
	CompanyPicker,
	companyPickerCopy,
	type PickedCompany,
} from "@/components/company-picker/company-picker";
import { emptyCompanyReview } from "@/lib/company-changes";
import { companyCopy } from "@/lib/job-listing-order/copy";
import { type CompanyValues, emptyCompany } from "@/lib/job-listing-order/form-values";
import { type CompanyCard, CompanyConfirmCard } from "./company-confirm-card";
import { FormRow } from "./form-row";
import { NewCompanyFields } from "./new-company-fields";
import { OrderSection } from "./order-section";
import { PACKAGE_SECTION_ID } from "./package-picker";
import type { OrderFormApi } from "./use-order-form";

function selectedName(value: CompanyValues, companies: readonly CompanyOption[]) {
	if (value.kind === "new") return value.displayName || value.registryName;
	return companies.find((company) => company._id === value.companyId)?.name ?? "";
}

function toCompanyValues(picked: PickedCompany): CompanyValues {
	if (picked.kind === "existing") return { ...emptyCompany, companyId: picked.company._id };
	const { orgNumber, name } = picked.hit;
	return { ...emptyCompany, kind: "new", orgNumber, registryName: name, displayName: name };
}

export function CompanySection({
	form,
	companies,
	card,
}: Readonly<{
	form: OrderFormApi;
	companies: readonly CompanyOption[];
	card: CompanyCard | null | undefined;
}>) {
	const company = useSelector(form.store, (state) => state.values.company);

	const selectCompany = (next: CompanyValues) => {
		form.setFieldValue("company", next);
		form.setFieldValue("companyCorrect", emptyCompanyReview.companyCorrect);
		form.setFieldValue("companyChanges", emptyCompanyReview.companyChanges);
		form.setFieldValue("billing.addressId", "");
	};

	return (
		<OrderSection legend={companyCopy.legend}>
			<form.Field name="company.companyId">
				{(field) => (
					<FormRow
						label={companyPickerCopy.placeholder}
						htmlFor="order-company"
						errors={field.state.meta.errors}
					>
						<CompanyPicker
							id="order-company"
							selectedName={selectedName(company, companies)}
							selectedId={company.kind === "existing" ? company.companyId : undefined}
							companies={companies}
							invalid={field.state.meta.errors.length > 0}
							onChange={(picked) => selectCompany(toCompanyValues(picked))}
						/>
					</FormRow>
				)}
			</form.Field>
			{company.kind === "existing" && company.companyId && card && (
				<form.Field name="companyCorrect">
					{(answer) => (
						<form.Field name="companyChanges">
							{(changes) => (
								<CompanyConfirmCard
									key={card._id}
									id="order-company"
									card={card}
									answer={answer}
									changes={changes}
									renderField={(name, render) => (
										<form.Field name={`companyChanges.${name}`}>{render}</form.Field>
									)}
									onSaved={() =>
										document
											.getElementById(PACKAGE_SECTION_ID)
											?.scrollIntoView({ behavior: "smooth", block: "nearest" })
									}
								/>
							)}
						</form.Field>
					)}
				</form.Field>
			)}
			{company.kind === "new" && (
				<NewCompanyFields
					key={company.orgNumber}
					id="order-company"
					orgNumber={company.orgNumber}
					registryName={company.registryName}
					renderField={(name, render) => <form.Field name={`company.${name}`}>{render}</form.Field>}
				/>
			)}
		</OrderSection>
	);
}
