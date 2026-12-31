import {
	type FeedbackReport,
	isCompanyQuestion,
	type ReportTextAnswer,
} from "@workspace/shared/feedback/report";
import { FeedbackReportView } from "@workspace/ui/components/feedback/report";

export const COMPANY_PREVIEW_TITLE = "Slik ser bedriften den";

export const CompanyReportPreview = ({
	report,
	answers,
}: Readonly<{ report: FeedbackReport; answers: ReportTextAnswer[] }>) => (
	<FeedbackReportView
		report={{ ...report, questions: report.questions.filter(({ key }) => isCompanyQuestion(key)) }}
		answers={answers}
		allowExport={false}
	/>
);
