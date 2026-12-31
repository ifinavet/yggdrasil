"use client";

import { useSelector } from "@tanstack/react-form";
import { JOB_LISTING_ORDER_EMAIL } from "@workspace/shared/constants";
import { LabeledField } from "@workspace/ui/components/form-fields";
import {
	type CompanyOption,
	CompanyPicker,
	companyPickerCopy,
	type SelectedCompany,
} from "@/components/company-picker/company-picker";
import { emptyCompanyReview } from "@/lib/company-changes";
import { companyCopy } from "@/lib/job-listing-order/copy";
import { type CompanyValues, emptyCompany } from "@/lib/job-listing-order/form-values";
import { type CompanyCard, CompanyConfirmCard } from "./company-confirm-card";
import { NewCompanyFields } from "./new-company-fields";
import { OrderSection } from "./order-section";
import { PACKAGE_SECTION_ID } from "./package-picker";
import type { OrderFormApi } from "./use-order-form";

function getSelectedCompanyName(value: CompanyValues, companies: readonly CompanyOption[]) {
	if (value.kind === "new") return value.displayName || value.registryName;
	return companies.find((company) => company._id === value.companyId)?.name ?? "";
}

function toCompanyValues(company: SelectedCompany): CompanyValues {
	if (company.kind === "existing") return { ...emptyCompany, companyId: company.company._id };
	const { orgNumber, name } = company.hit;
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
					<LabeledField field={field} label={companyPickerCopy.placeholder}>
						{({ id, "aria-invalid": invalid }) => (
							<CompanyPicker
								id={id}
								selectedName={getSelectedCompanyName(company, companies)}
								selectedId={company.kind === "existing" ? company.companyId : undefined}
								companies={companies}
								isInvalid={invalid}
								contactEmail={JOB_LISTING_ORDER_EMAIL}
								onChange={(selectedCompany) => selectCompany(toCompanyValues(selectedCompany))}
							/>
						)}
					</LabeledField>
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
					orgNumber={company.orgNumber}
					registryName={company.registryName}
					renderField={(name, render) => <form.Field name={`company.${name}`}>{render}</form.Field>}
				/>
			)}
		</OrderSection>
	);
}
