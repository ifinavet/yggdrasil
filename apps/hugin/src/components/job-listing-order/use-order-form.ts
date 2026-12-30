"use client";

import { useForm } from "@tanstack/react-form";
import type { JobListingOrderSettings } from "@workspace/shared/job-listing-orders";
import { getOsloDay } from "@workspace/shared/time";
import { type RefObject, useState } from "react";
import { loadDraft } from "@/lib/job-listing-order/draft";
import { createEmptyOrderForm, type OrderFormValues } from "@/lib/job-listing-order/form-values";
import { findOrderFormErrors, type OrderContext } from "@/lib/job-listing-order/submit";

export function useOrderForm({
	settings,
	context,
	onSubmit,
}: Readonly<{
	settings: JobListingOrderSettings;
	context: RefObject<OrderContext>;
	onSubmit: (values: OrderFormValues) => Promise<void>;
}>) {
	const [defaultValues] = useState(() => loadDraft() ?? createEmptyOrderForm());
	return useForm({
		defaultValues,
		validators: {
			onSubmit: ({ value }) => {
				const errors = findOrderFormErrors(
					value,
					context.current,
					settings,
					getOsloDay(Date.now()),
				);
				return Object.keys(errors).length > 0 ? { fields: errors } : undefined;
			},
		},
		onSubmit: ({ value }) => onSubmit(value),
	});
}

export type OrderFormApi = ReturnType<typeof useOrderForm>;
