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
import type { CompanyOnFile } from "@/lib/company-changes";

export function useApplicationForm({
	defaultValues,
	products,
	companyOnFile,
	onSubmit,
	onSubmitInvalid,
}: {
	defaultValues: ApplicationDraft;
	products?: readonly OfferedProduct[];
	companyOnFile: RefObject<CompanyOnFile | null>;
	onSubmit: (application: ApplicationForm, draft: ApplicationDraft) => Promise<void>;
	onSubmitInvalid: (draft: ApplicationDraft) => void;
}) {
	return useForm({
		defaultValues,
		validationLogic: revalidateLogic({ mode: "submit", modeAfterSubmission: "change" }),
		validators: {
			onDynamic: (draft) => validateApplicationDraft(draft, products, companyOnFile.current),
		},
		onSubmit: ({ value }) =>
			onSubmit(applicationFormSchema.parse(toSubmission(value, companyOnFile.current)), value),
		onSubmitInvalid: ({ value }) => onSubmitInvalid(value),
	});
}

export type ApplicationFormApi = ReturnType<typeof useApplicationForm>;
