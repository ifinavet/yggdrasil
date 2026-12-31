import { api } from "@workspace/backend/convex/api";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import { isValidOrgNumber } from "@workspace/shared/semester/org-number";
import { useQuery } from "convex/react";
import { useMemo } from "react";
import {
	type CompanyOption,
	CompanyPicker,
	formatHitMeta,
	type SelectedCompany,
} from "@/components/company-picker/company-picker";
import { formatFieldError } from "@/components/input-cards/question-block";
import {
	type CompanyCard,
	CompanyConfirmCard,
} from "@/components/job-listing-order/company-confirm-card";
import { NewCompanyFields } from "@/components/job-listing-order/new-company-fields";
import { type DraftCompany, emptyNewCompany } from "@/lib/company-application";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import { emptyCompanyReview } from "@/lib/company-changes";
import {
	ApplicationQuestion,
	buildAnswerAria,
	FieldLabel,
	FormSection,
	TextAnswer,
} from "./application-question";
import type { ApplicationFormApi } from "./use-application-form";

const NO_COMPANIES: readonly CompanyOption[] = [];

function toDraftCompany(company: SelectedCompany): DraftCompany {
	if (company.kind === "existing") {
		const { _id, orgNumber, name } = company.company;
		return { orgNumber: String(orgNumber), name, companyId: _id };
	}
	const { orgNumber, name, organizationForm, city } = company.hit;
	return { orgNumber, name, organizationForm, ...(city ? { city } : {}) };
}

export function CompanyQuestions({
	form,
	card,
}: Readonly<{ form: ApplicationFormApi; card: CompanyCard | null | undefined }>) {
	const all = useQuery(api.companies.queries.pickerOptions);
	const companies = useMemo(
		() => all?.filter((company) => isValidOrgNumber(String(company.orgNumber))) ?? NO_COMPANIES,
		[all],
	);

	return (
		<>
			<FormSection>{COPY.sections.company}</FormSection>

			<form.Field name="company">
				{(field) => {
					const error = formatFieldError(field);
					const company = field.state.value;
					return (
						<ApplicationQuestion
							name="company"
							label={COPY.company.label}
							labelTargetId="company"
							error={error}
						>
							<CompanyPicker
								id="company"
								selectedName={company?.name ?? ""}
								selectedId={
									companies.find((option) => String(option.orgNumber) === company?.orgNumber)?._id
								}
								companies={companies}
								isInvalid={Boolean(error)}
								describedBy={buildAnswerAria("company", error)["aria-describedby"]}
								contactEmail={COMPANY_CONTACT_EMAIL}
								onChange={(pickerCompany) => {
									const selectedCompany = toDraftCompany(pickerCompany);
									field.handleChange(selectedCompany);
									form.setFieldValue("newCompany", {
										...emptyNewCompany,
										displayName: selectedCompany.companyId ? "" : selectedCompany.name,
									});
									form.setFieldValue("companyCorrect", emptyCompanyReview.companyCorrect);
									form.setFieldValue("companyChanges", emptyCompanyReview.companyChanges);
									form.setFieldValue("billing.addressId", "");
								}}
							/>
							{company?.companyId && (
								<p className="m-0 mt-2 text-caption text-muted-foreground tabular-nums">
									{formatHitMeta(company)}
								</p>
							)}
							{company?.companyId && card && (
								<div className="mt-3">
									<form.Field name="companyCorrect">
										{(answer) => (
											<form.Field name="companyChanges">
												{(changes) => (
													<CompanyConfirmCard
														key={card._id}
														id="company"
														card={card}
														answer={answer}
														changes={changes}
														renderField={(name, render) => (
															<form.Field name={`companyChanges.${name}`}>{render}</form.Field>
														)}
														onSaved={() =>
															document
																.querySelector('[data-question="contact"]')
																?.scrollIntoView({ behavior: "smooth", block: "nearest" })
														}
													/>
												)}
											</form.Field>
										)}
									</form.Field>
								</div>
							)}
							{company && !company.companyId && (
								<div className="mt-3">
									<NewCompanyFields
										key={company.orgNumber}
										orgNumber={company.orgNumber}
										registryName={company.name}
										renderField={(name, render) => (
											<form.Field name={`newCompany.${name}`}>{render}</form.Field>
										)}
									/>
								</div>
							)}
						</ApplicationQuestion>
					);
				}}
			</form.Field>
			<form.Field name="contact">
				{(field) => {
					const error = formatFieldError(field);
					const contact = field.state.value;
					const aria = buildAnswerAria("contact", error);
					return (
						<ApplicationQuestion name="contact" label={COPY.contact.label} error={error}>
							<div className="grid gap-3">
								<FieldLabel htmlFor="contact-name" label={COPY.contact.name}>
									<TextAnswer
										id="contact-name"
										value={contact.name}
										onValueChange={(name) => field.handleChange({ ...contact, name })}
										isInvalid={Boolean(error)}
										autoComplete="name"
										{...aria}
									/>
								</FieldLabel>
								<FieldLabel htmlFor="contact-email" label={COPY.contact.email}>
									<TextAnswer
										id="contact-email"
										type="email"
										inputMode="email"
										value={contact.email}
										onValueChange={(email) => field.handleChange({ ...contact, email })}
										isInvalid={Boolean(error)}
										autoComplete="email"
										{...aria}
									/>
								</FieldLabel>
								<FieldLabel htmlFor="contact-phone" label={COPY.contact.phone}>
									<TextAnswer
										id="contact-phone"
										type="tel"
										inputMode="tel"
										value={contact.phone}
										onValueChange={(phone) => field.handleChange({ ...contact, phone })}
										isInvalid={Boolean(error)}
										autoComplete="tel"
										{...aria}
									/>
								</FieldLabel>
							</div>
						</ApplicationQuestion>
					);
				}}
			</form.Field>
		</>
	);
}
