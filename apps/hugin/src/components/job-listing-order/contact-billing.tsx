"use client";

import { useSelector } from "@tanstack/react-form";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { FieldLabel } from "@workspace/ui/components/field";
import { LabeledField, TextField } from "@workspace/ui/components/form-fields";
import { useState } from "react";
import { BillingAddressPicker, useSavedBilling } from "@/components/billing-address-picker";
import { billingCopy, contactCopy } from "@/lib/job-listing-order/copy";
import { AddressInput } from "./address-input";
import { OrderSection } from "./order-section";
import type { OrderFormApi } from "./use-order-form";

export function ContactFieldset({ form }: Readonly<{ form: OrderFormApi }>) {
	return (
		<OrderSection legend={contactCopy.legend}>
			<form.Field name="contact.name">
				{(field) => <TextField field={field} label={contactCopy.name} autoComplete="name" />}
			</form.Field>
			<div className="grid gap-5 sm:grid-cols-2">
				<form.Field name="contact.email">
					{(field) => (
						<TextField field={field} label={contactCopy.email} type="email" autoComplete="email" />
					)}
				</form.Field>
				<form.Field name="contact.phone">
					{(field) => (
						<TextField field={field} label={contactCopy.phone} type="tel" autoComplete="tel" />
					)}
				</form.Field>
			</div>
		</OrderSection>
	);
}

export function BillingFieldset({ form }: Readonly<{ form: OrderFormApi }>) {
	const companyId = useSelector(form.store, ({ values }) => values.company.companyId);
	const saved = useSavedBilling(companyId);
	const [inputId, setInputId] = useState<string>();
	return (
		<OrderSection legend={billingCopy.legend}>
			<form.Field name="billing.addressId">
				{({ state, handleChange }) => (
					<>
						<BillingAddressPicker
							savedAddresses={saved}
							value={state.value}
							onChange={handleChange}
						/>
						{!state.value && (
							<>
								<form.Field name="billing.address">
									{(field) => (
										<LabeledField field={field} id={inputId} label={billingCopy.address}>
											{({ "aria-invalid": invalid }) => (
												<AddressInput
													label={billingCopy.address}
													value={field.state.value}
													isInvalid={invalid}
													onBlur={field.handleBlur}
													onChange={field.handleChange}
													onInputId={setInputId}
												/>
											)}
										</LabeledField>
									)}
								</form.Field>
								<form.Field name="billing.email">
									{(field) => <TextField field={field} label={billingCopy.email} type="email" />}
								</form.Field>
							</>
						)}
					</>
				)}
			</form.Field>
			<form.Field name="billing.reference">
				{(field) => <TextField field={field} label={billingCopy.reference} />}
			</form.Field>
			<form.Field name="ehfInvoice">
				{(field) => (
					<div className="flex items-center gap-3">
						<Checkbox
							id="order-ehf-invoice"
							checked={field.state.value}
							onCheckedChange={(checked) => field.handleChange(checked === true)}
						/>
						<FieldLabel htmlFor="order-ehf-invoice">{billingCopy.ehfInvoice}</FieldLabel>
					</div>
				)}
			</form.Field>
		</OrderSection>
	);
}
