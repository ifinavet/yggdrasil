"use client";

import { api } from "@workspace/backend/convex/api";
import { EmailLinkConfirmPage } from "@/components/email-link-confirm-page";
import { COMPANY_APPLICATION_COPY as COPY } from "@/lib/company-application-questions";
import { ApplicationReceipt } from "./application-receipt";

const confirmation = api.semesterPlanning.applications.confirmation;

export function ConfirmApplicationPage() {
	return (
		<EmailLinkConfirmPage
			link={confirmation.link}
			confirm={confirmation.confirm}
			copy={COPY.confirm}
			formPath="/bestill-bedpres"
			Receipt={ApplicationReceipt}
		/>
	);
}
