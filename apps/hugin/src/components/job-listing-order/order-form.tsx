"use client";

import { useSelector } from "@tanstack/react-form";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	calculateOrderPriceOre,
	JOB_LISTING_ORDER_DEFAULTS,
	type JobListingOrderSettings,
} from "@workspace/shared/job-listing-orders";
import { formatNokFromOre } from "@workspace/shared/products";
import { getOsloDay } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { FieldError, FieldLabel } from "@workspace/ui/components/field";
import { TextareaField } from "@workspace/ui/components/form-fields";
import { Heading } from "@workspace/ui/components/title";
import { useAction, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import type { CompanyOption } from "@/components/company-picker/company-picker";
import { formatErrorText } from "@/components/input-cards/question-block";
import type { RegisteredCompany } from "@/lib/company-changes";
import { orderPageCopy, submitCopy } from "@/lib/job-listing-order/copy";
import { clearDraft, saveDraft } from "@/lib/job-listing-order/draft";
import {
	buildSubmissionAttempt,
	type OrderContext,
	type SubmissionAttempt,
	toOrderForm,
} from "@/lib/job-listing-order/submit";
import { CompanySection } from "./company-section";
import { BillingFieldset, ContactFieldset } from "./contact-billing";
import styles from "./order-form.module.css";
import { type ListingProduct, PackagePicker } from "./package-picker";
import { type OrderFormApi, useOrderForm } from "./use-order-form";

export type SubmittedOrder = Readonly<{ email: string; submissionId: string }>;

export function OrderForm({
	settings,
	product,
	companies,
	onSubmitted,
}: Readonly<{
	settings: JobListingOrderSettings;
	product: ListingProduct;
	companies: readonly CompanyOption[];
	onSubmitted: (order: SubmittedOrder) => void;
}>) {
	const submit = useAction(api.jobListingOrders.submit.submit);
	const formElement = useRef<HTMLFormElement>(null);
	const [submitError, setSubmitError] = useState<string>();
	const submissionAttempt = useRef<SubmissionAttempt>(undefined);
	const context = useRef<OrderContext>({ productId: product._id, registeredCompany: null });

	const form = useOrderForm({
		settings,
		context,
		onSubmit: async (values) => {
			setSubmitError(undefined);
			const orderForm = toOrderForm(values, context.current);
			submissionAttempt.current = buildSubmissionAttempt(orderForm, submissionAttempt.current);
			const { submissionId } = submissionAttempt.current;
			try {
				await submit({
					form: orderForm,
					submissionId,
					website: values.website,
				});
				clearDraft();
				onSubmitted({ email: values.contact.email, submissionId });
			} catch (error) {
				setSubmitError(getConvexErrorMessage(error, submitCopy.failed));
			}
		},
	});

	const values = useSelector(form.store, (state) => state.values);
	const isSubmitting = useSelector(form.store, (state) => state.isSubmitting);
	const { company } = values;
	const card = useQuery(
		api.jobListingOrders.form.companyCard,
		company.kind === "existing" && company.companyId
			? { companyId: company.companyId as Id<"companies"> }
			: "skip",
	);
	const registeredCompany: RegisteredCompany | null = card ?? null;
	context.current = { productId: product._id, registeredCompany };

	useEffect(() => {
		saveDraft(values);
	}, [values]);

	const today = getOsloDay(Date.now());
	const submitForm = async () => {
		await form.handleSubmit();
		if (form.state.isValid) return;
		setSubmitError(submitCopy.invalid);
		formElement.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	};

	return (
		<div className={`${styles.form} mx-auto w-full max-w-3xl`}>
			<Heading as="h1" className="mb-2 text-primary">
				{orderPageCopy.title}
			</Heading>
			<p className="mb-8 text-muted-foreground">
				{settings.intro === JOB_LISTING_ORDER_DEFAULTS.intro ? orderPageCopy.intro : settings.intro}
			</p>
			<p className={styles.guide}>{orderPageCopy.guide}</p>
			<form
				ref={formElement}
				noValidate
				onSubmit={(event) => {
					event.preventDefault();
					void submitForm();
				}}
			>
				<fieldset disabled={isSubmitting} className="relative flex min-w-0 flex-col gap-6">
					<CompanySection form={form} companies={companies} card={card} />
					<PackagePicker form={form} product={product} settings={settings} today={today} />
					<ContactFieldset form={form} />
					<BillingFieldset form={form} />
					<SubmitSection
						form={form}
						price={formatNokFromOre(
							calculateOrderPriceOre(product, values.listings.length, values.startup),
						)}
					/>
				</fieldset>
				{submitError && (
					<p role="alert" className="mt-6 text-sm text-destructive">
						{submitError}
					</p>
				)}
				<Button type="submit" disabled={isSubmitting} size="xl" className="mt-6 w-full">
					{isSubmitting ? submitCopy.submitting : submitCopy.submit}
				</Button>
			</form>
		</div>
	);
}

function SubmitSection({ form, price }: Readonly<{ form: OrderFormApi; price: string }>) {
	return (
		<div className="flex flex-col gap-5 border-t pt-8">
			<form.Field name="note">
				{(field) => <TextareaField field={field} label={submitCopy.note} rows={3} />}
			</form.Field>
			<form.Field name="website">
				{(field) => (
					<div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
						<label htmlFor="order-website">{submitCopy.honeypot}</label>
						<input
							id="order-website"
							tabIndex={-1}
							autoComplete="off"
							value={field.state.value}
							onChange={(event) => field.handleChange(event.target.value)}
						/>
					</div>
				)}
			</form.Field>
			<form.Field name="confirmAmount">
				{(field) => (
					<div className="flex flex-col gap-2">
						<div className="flex items-start gap-3">
							<Checkbox
								id="order-confirm-amount"
								checked={field.state.value}
								aria-invalid={field.state.meta.errors.length > 0}
								onCheckedChange={(checked) => field.handleChange(checked === true)}
							/>
							<FieldLabel htmlFor="order-confirm-amount" className="leading-snug">
								{submitCopy.confirmAmount(price)}
							</FieldLabel>
						</div>
						<FieldError>{formatErrorText(field.state.meta.errors)}</FieldError>
					</div>
				)}
			</form.Field>
		</div>
	);
}
