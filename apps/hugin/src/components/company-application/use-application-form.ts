import { revalidateLogic, useForm } from "@tanstack/react-form";
import type { ApplicationForm } from "@workspace/shared/semester/application";
import {
	type ApplicationDraft,
	applicationSubmissionSchema,
	type OfferedProduct,
	validateApplicationDraft,
} from "@/lib/company-application";

export function useApplicationForm({
	defaultValues,
	products,
	onSubmit,
	onSubmitInvalid,
}: {
	defaultValues: ApplicationDraft;
	products?: readonly OfferedProduct[];
	onSubmit: (application: ApplicationForm, draft: ApplicationDraft) => Promise<void>;
	onSubmitInvalid: (draft: ApplicationDraft) => void;
}) {
	return useForm({
		defaultValues,
		validationLogic: revalidateLogic({ mode: "submit", modeAfterSubmission: "change" }),
		validators: { onDynamic: (draft) => validateApplicationDraft(draft, products) },
		onSubmit: ({ value }) => onSubmit(applicationSubmissionSchema.parse(value), value),
		onSubmitInvalid: ({ value }) => onSubmitInvalid(value),
	});
}

export type ApplicationFormApi = ReturnType<typeof useApplicationForm>;
