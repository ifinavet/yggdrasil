import {
	type FeedbackReport,
	isCompanyQuestion,
	type ReportTextAnswer,
} from "@workspace/shared/feedback/report";
import { FeedbackReportView } from "@workspace/ui/components/feedback/report";
import type { ReportTopic } from "@workspace/ui/lib/report-topics";
import { useState } from "react";

export const COMPANY_PREVIEW_TITLE = "Slik ser bedriften den";

export function CompanyReportPreview({
	report,
	answers,
}: Readonly<{ report: FeedbackReport; answers: ReportTextAnswer[] }>) {
	const [topic, setTopic] = useState<ReportTopic | null>(null);
	return (
		<FeedbackReportView
			report={{
				...report,
				questions: report.questions.filter(({ key }) => isCompanyQuestion(key)),
			}}
			answers={answers}
			topic={topic}
			onTopicChange={setTopic}
			allowExport={false}
		/>
	);
}
