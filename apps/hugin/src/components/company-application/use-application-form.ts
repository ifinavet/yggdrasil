import { revalidateLogic, useForm } from "@tanstack/react-form";
import {
	type ApplicationForm,
	applicationFormSchema,
} from "@workspace/shared/semester/application";
import type { RefObject } from "react";
import {
	type ApplicationDraft,
	type OfferedProduct,
	toSubmission,
	validateApplicationDraft,
} from "@/lib/company-application";
import type { RegisteredCompany } from "@/lib/company-changes";

export function useApplicationForm({
	defaultValues,
	products,
	registeredCompany,
	onSubmit,
	onSubmitInvalid,
}: {
	defaultValues: ApplicationDraft;
	products?: readonly OfferedProduct[];
	registeredCompany: RefObject<RegisteredCompany | null>;
	onSubmit: (application: ApplicationForm, draft: ApplicationDraft) => Promise<void>;
	onSubmitInvalid: (draft: ApplicationDraft) => void;
}) {
	return useForm({
		defaultValues,
		validationLogic: revalidateLogic({ mode: "submit", modeAfterSubmission: "change" }),
		validators: {
			onDynamic: (draft) => validateApplicationDraft(draft, products, registeredCompany.current),
		},
		onSubmit: ({ value }) =>
			onSubmit(applicationFormSchema.parse(toSubmission(value, registeredCompany.current)), value),
		onSubmitInvalid: ({ value }) => onSubmitInvalid(value),
	});
}

export type ApplicationFormApi = ReturnType<typeof useApplicationForm>;
