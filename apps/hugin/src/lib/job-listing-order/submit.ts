import type { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import {
	buildJobListingOrderSchema,
	type JobListingOrderSettings,
} from "@workspace/shared/job-listing-orders";
import type { FunctionArgs } from "convex/server";
import { buildChangePayload, type RegisteredCompany } from "@/lib/company-changes";
import { companyCopy } from "./copy";
import type { OrderFormValues } from "./form-values";

export type OrderFormArgs = FunctionArgs<typeof api.jobListingOrders.submit.submit>["form"];

export type OrderContext = Readonly<{
	productId: string;
	registeredCompany: RegisteredCompany | null;
}>;

function buildOrderCompany({ company }: OrderFormValues): OrderFormArgs["company"] {
	if (company.kind === "existing") return { kind: "existing", companyId: company.companyId };
	return {
		kind: "new",
		orgNumber: company.orgNumber,
		displayName: company.displayName,
		description: company.description,
		logo: company.logo,
	};
}

function buildOrderBilling({
	billing: { addressId, address, email, reference },
}: OrderFormValues): OrderFormArgs["billing"] {
	return addressId
		? { addressId: addressId as Id<"billingAddresses">, reference }
		: { address, email, reference };
}

export function toOrderForm(values: OrderFormValues, context: OrderContext): OrderFormArgs {
	const changes =
		values.company.kind === "existing"
			? buildChangePayload(values, context.registeredCompany)
			: undefined;
	const note = values.note.trim();
	const { name, email, phone } = values.contact;
	return {
		company: buildOrderCompany(values),
		...(changes ? { companyChanges: changes } : {}),
		productId: context.productId,
		startup: values.startup,
		listings: values.listings,
		contact: { name, email, ...(phone.trim() ? { phone } : {}) },
		billing: buildOrderBilling(values),
		ehfInvoice: values.ehfInvoice,
		...(note ? { note } : {}),
		confirmAmount: values.confirmAmount,
	};
}

export function formatFieldPath(path: readonly PropertyKey[]): string {
	return path
		.map((segment, index) => {
			if (typeof segment === "number") return `[${segment}]`;
			return index === 0 ? String(segment) : `.${String(segment)}`;
		})
		.join("");
}

export function findOrderFormErrors(
	values: OrderFormValues,
	context: OrderContext,
	settings: JobListingOrderSettings,
	today: string,
): Record<string, string> {
	const errors: Record<string, string> = {};
	if (values.company.kind === "existing" && values.company.companyId && !values.companyCorrect) {
		errors.companyCorrect = companyCopy.answerRequired;
	}
	const result = buildJobListingOrderSchema(settings, today).safeParse(
		toOrderForm(values, context),
	);
	for (const issue of result.success ? [] : result.error.issues) {
		const path = formatFieldPath(issue.path);
		errors[path] ??= issue.message;
	}
	return errors;
}

export type SubmissionAttempt = { payload: string; submissionId: string };

export function buildSubmissionAttempt(
	form: OrderFormArgs,
	previousAttempt?: SubmissionAttempt,
): SubmissionAttempt {
	const payload = JSON.stringify(form);
	return previousAttempt?.payload === payload
		? previousAttempt
		: { payload, submissionId: crypto.randomUUID() };
}
