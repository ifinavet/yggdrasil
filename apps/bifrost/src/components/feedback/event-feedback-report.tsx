"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { reportAccessDeniedMessage } from "@workspace/shared/feedback/report";
import { Card, CardContent } from "@workspace/ui/components/card";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { FeedbackReportResponses } from "@workspace/ui/components/feedback/report";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { ReportPreview, ReportReview } from "./report-review";

type EventReport = FunctionReturnType<typeof api.feedback.reports.queries.getEventReport>;
type EnabledReport = Extract<NonNullable<EventReport>, { enabled: true }>;
type PreparedReport = EnabledReport["report"];
type ReportAnswers = FunctionReturnType<
	typeof api.feedback.reports.queries.getReportAnswers
>["page"];

export function EventFeedbackReport({
	eventId,
	emptyText,
}: Readonly<{ eventId: Id<"events">; emptyText?: string }>) {
	const data = useQuery(api.feedback.reports.queries.getEventReport, { eventId });
	if (data === undefined) return <ResponsesSkeleton label="Henter rapport" />;
	if (data && !data.enabled) return data.canView ? null : <ReportAccessDenied />;
	if (!data) return emptyText ? <EmptyState title={emptyText} /> : null;
	if (data.campaignStatus !== "closed") return <LiveReport eventId={eventId} />;
	return <ClosedReport data={data} />;
}

function ResponsesSkeleton({ label }: Readonly<{ label: string }>) {
	return (
		<LoadingRegion label={label} className="space-y-4">
			<CardSkeleton lines={2} />
			<CardSkeleton lines={4} />
			<CardSkeleton lines={4} />
		</LoadingRegion>
	);
}

function LiveReport({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const live = useQuery(api.feedback.reports.live.getLiveReport, { eventId });
	if (live === undefined) return <ResponsesSkeleton label="Henter svar" />;
	if (!live || live.report.totalResponses === 0) return <p>Ingen svar ennå.</p>;
	return <FeedbackReportResponses report={live.report} answers={live.answers} />;
}

function ClosedReport({ data }: Readonly<{ data: EnabledReport }>) {
	const prepare = useMutation(api.feedback.reports.build.prepare);
	const [error, setError] = useState<string | null>(null);
	const report = data.report;
	const unpreparedCampaignId = report ? null : data.campaignId;
	useEffect(() => {
		if (unpreparedCampaignId)
			void prepare({ campaignId: unpreparedCampaignId }).catch(() =>
				setError("Kunne ikke klargjøre rapporten. Last siden på nytt for å prøve igjen."),
			);
	}, [unpreparedCampaignId, prepare]);
	const {
		results: answers,
		status,
		loadMore,
	} = usePaginatedQuery(
		api.feedback.reports.queries.getReportAnswers,
		report && report.status !== "building" ? { reportId: report._id } : "skip",
		{ initialNumItems: 100 },
	);
	useEffect(() => {
		if (status === "CanLoadMore") loadMore(100);
	}, [status, loadMore]);
	if (error) return <p role="alert">{error}</p>;
	return <ReportBody report={report} answers={answers} answersLoaded={status === "Exhausted"} />;
}

function ReportBody({
	report,
	answers,
	answersLoaded,
}: Readonly<{
	report: PreparedReport;
	answers: ReportAnswers;
	answersLoaded: boolean;
}>) {
	if (!report || report.status === "building") return <p>Klargjør rapport …</p>;
	if (!answersLoaded) return <ResponsesSkeleton label="Henter svar" />;
	const ReportContent = report.isClosed ? ReportPreview : ReportReview;
	return <ReportContent report={report} answers={answers} />;
}

function ReportAccessDenied() {
	return (
		<Card>
			<CardContent className="flex items-center gap-3">
				<Lock className="size-5 shrink-0 text-muted-foreground" />
				<p>{reportAccessDeniedMessage}</p>
			</CardContent>
		</Card>
	);
}
