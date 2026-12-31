"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { useAllPages } from "@/hooks/use-all-pages";

type EventReport = FunctionReturnType<typeof api.feedback.reports.queries.getEventReport>;
type EnabledReport = Extract<NonNullable<EventReport>, { enabled: true }>;
export type PreparedReport = NonNullable<EnabledReport["report"]>;
type ReportAnswers = FunctionReturnType<
	typeof api.feedback.reports.queries.getReportAnswers
>["page"];
type LiveReport = NonNullable<FunctionReturnType<typeof api.feedback.reports.live.getLiveReport>>;

export type ReportState =
	| { kind: "loading" | "none" | "denied" | "building" | "failed" }
	| ({ kind: "live" } & Pick<LiveReport, "report" | "answers">)
	| { kind: "review" | "closed"; report: PreparedReport; answers: ReportAnswers };

function useReportPreparation(campaignId: Id<"feedbackCampaigns"> | null) {
	const prepare = useMutation(api.feedback.reports.build.prepare);
	const [hasFailed, setHasFailed] = useState(false);
	useEffect(() => {
		if (campaignId) void prepare({ campaignId }).catch(() => setHasFailed(true));
	}, [campaignId, prepare]);
	return hasFailed;
}

function resolveLiveState(live: LiveReport | null | undefined): ReportState {
	if (live === undefined) return { kind: "loading" };
	return live ? { kind: "live", report: live.report, answers: live.answers } : { kind: "none" };
}

function useLiveState(eventId: Id<"events">, isEnabled: boolean) {
	const live = useQuery(api.feedback.reports.live.getLiveReport, isEnabled ? { eventId } : "skip");
	return resolveLiveState(live);
}

function useClosedState(data: EnabledReport | null): ReportState {
	const report = data?.report ?? null;
	const hasFailed = useReportPreparation(data && !report ? data.campaignId : null);
	const { results: answers, isComplete } = useAllPages(
		api.feedback.reports.queries.getReportAnswers,
		report && report.status !== "building" ? { reportId: report._id } : "skip",
		100,
	);
	if (hasFailed) return { kind: "failed" };
	if (!report || report.status === "building") return { kind: "building" };
	if (!isComplete) return { kind: "loading" };
	return { kind: report.isClosed ? "closed" : "review", report, answers };
}

export function useEventReport(eventId: Id<"events">): ReportState {
	const data = useQuery(api.feedback.reports.queries.getEventReport, { eventId });
	const enabledReport = data?.enabled ? data : null;
	const isClosed = enabledReport?.campaignStatus === "closed";
	const live = useLiveState(eventId, enabledReport !== null && !isClosed);
	const closedState = useClosedState(isClosed ? enabledReport : null);
	if (data === undefined) return { kind: "loading" };
	if (data === null) return { kind: "none" };
	if (!data.enabled) return { kind: data.canView ? "none" : "denied" };
	return isClosed ? closedState : live;
}
