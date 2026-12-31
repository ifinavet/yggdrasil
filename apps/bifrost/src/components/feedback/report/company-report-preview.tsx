import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { FeedbackReportView } from "@workspace/ui/components/feedback/report";
import { CLOSED_VIEW } from "@workspace/ui/lib/report-view";
import { useQuery } from "convex/react";
import { useState } from "react";
import { ReportRowsSkeleton } from "./report-skeleton";

export const COMPANY_PREVIEW_TITLE = "Slik ser bedriften den";

export function CompanyReportPreview({ reportId }: Readonly<{ reportId: Id<"feedbackReports"> }>) {
	const [view, setView] = useState(CLOSED_VIEW);
	const companyReport = useQuery(api.feedback.reports.queries.getCompanyReport, { reportId });
	if (!companyReport)
		return (
			<div className="p-8">
				<ReportRowsSkeleton />
			</div>
		);
	return (
		<FeedbackReportView {...companyReport} view={view} onViewChange={setView} allowExport={false} />
	);
}
