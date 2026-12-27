import { useStore } from "@tanstack/react-form";
import { MIDGARD_URL } from "@workspace/shared/constants";
import { CheckboxLine, linkClass } from "@/components/form-controls";
import { fieldErrorText, questionIds } from "@/components/input-cards/question-block";
import { needsBilling, questionNumber, TEXT_LIMITS } from "@/lib/company-application";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import {
	ApplicationQuestion,
	answerAria,
	FieldLabel,
	FormSection,
	LongTextAnswer,
	TextAnswer,
} from "./application-question";
import type { ApplicationFormApi } from "./use-application-form";

export function BillingQuestions({
	form,
	termsUrl,
}: Readonly<{ form: ApplicationFormApi; termsUrl?: string }>) {
	const hasBilling = useStore(form.store, ({ values }) => values.company?.hasBilling === true);
	const showFields = useStore(form.store, ({ values }) => needsBilling(values));
	return (
		<>
			<FormSection>{COPY.sections.billing}</FormSection>

			<form.Field name="billing">
				{(field) => {
					const error = fieldErrorText(field);
					const billing = field.state.value;
					const aria = answerAria("billing", error);
					return (
						<ApplicationQuestion name="billing" label={COPY.billing.label} error={error}>
							<div className="grid gap-3">
								{hasBilling && (
									<form.Field name="changeBilling">
										{(change) => (
											<CheckboxLine
												id="billing-change"
												checked={change.state.value}
												onChange={change.handleChange}
											>
												<label htmlFor="billing-change" className="cursor-pointer">
													{COPY.billing.change}
												</label>
											</CheckboxLine>
										)}
									</form.Field>
								)}
								{showFields && (
									<>
										<FieldLabel htmlFor="billing-address" label={COPY.billing.address}>
											<LongTextAnswer
												id="billing-address"
												value={billing.address}
												onValueChange={(address) => field.handleChange({ ...billing, address })}
												invalid={Boolean(error)}
												maxLength={TEXT_LIMITS.billingAddress}
												rows={2}
												className="min-h-[72px]"
												{...aria}
											/>
										</FieldLabel>
										<FieldLabel htmlFor="billing-email" label={COPY.billing.email}>
											<TextAnswer
												id="billing-email"
												type="email"
												inputMode="email"
												value={billing.email}
												onValueChange={(email) => field.handleChange({ ...billing, email })}
												invalid={Boolean(error)}
												autoComplete="email"
												{...aria}
											/>
										</FieldLabel>
										<FieldLabel htmlFor="billing-reference" label={COPY.billing.reference}>
											<TextAnswer
												id="billing-reference"
												value={billing.reference}
												onValueChange={(reference) => field.handleChange({ ...billing, reference })}
												invalid={Boolean(error)}
												{...aria}
											/>
										</FieldLabel>
									</>
								)}
								<CheckboxLine
									id="billing-ehf"
									checked={billing.ehfInvoice}
									onChange={(ehfInvoice) => field.handleChange({ ...billing, ehfInvoice })}
								>
									<label htmlFor="billing-ehf" className="cursor-pointer">
										{COPY.billing.ehfInvoice}
									</label>
								</CheckboxLine>
							</div>
						</ApplicationQuestion>
					);
				}}
			</form.Field>

			<form.Field name="additionalInfo">
				{(field) => {
					const error = fieldErrorText(field);
					return (
						<ApplicationQuestion
							name="additionalInfo"
							label={COPY.additionalInfo.label}
							labelFor="additionalInfo"
							error={error}
						>
							<LongTextAnswer
								id="additionalInfo"
								value={field.state.value}
								onValueChange={field.handleChange}
								invalid={Boolean(error)}
								maxLength={TEXT_LIMITS.additionalInfo}
								rows={3}
								{...answerAria("additionalInfo", error)}
							/>
						</ApplicationQuestion>
					);
				}}
			</form.Field>

			<form.Field name="consent">
				{(field) => (
					<div data-question="consent" className="mt-[22px] scroll-mt-[56px]">
						<CheckboxLine
							id="consent"
							required
							checked={field.state.value}
							onChange={field.handleChange}
							error={fieldErrorText(field)}
							errorId={questionIds("consent").errorId}
						>
							<label htmlFor="consent" className="cursor-pointer">
								{questionNumber("consent")}. {COPY.consent.label}
							</label>{" "}
							<a
								href={`${MIDGARD_URL}/info/personvernerklaering`}
								target="_blank"
								rel="noreferrer"
								className={linkClass}
							>
								{COPY.consent.privacy}
							</a>
							{termsUrl && (
								<>
									{" "}
									<a href={termsUrl} target="_blank" rel="noreferrer" className={linkClass}>
										{COPY.consent.terms}
									</a>
								</>
							)}
						</CheckboxLine>
					</div>
				)}
			</form.Field>
		</>
	);
}
