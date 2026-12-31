"use client";

import type { CompanyReportData } from "@workspace/shared/feedback/report";
import { getOsloDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { ReportDetails } from "@workspace/ui/components/feedback/report-details";
import { type ReportContent, ReportOverview } from "@workspace/ui/components/feedback/report-overview";
import { Heading } from "@workspace/ui/components/title";
import { groupAnswers, labelFilters } from "@workspace/ui/lib/report-rows";
import { CLOSED_VIEW, REPORT_TOPICS, type ReportTopic, type ReportView } from "@workspace/ui/lib/report-view";
import { cn } from "@workspace/ui/lib/utils";
import { ArrowLeft, Download } from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import NavetLogo from "../../assets/navet/logo_n_blaa.webp";

type ReportProps = Readonly<Pick<CompanyReportData, "report" | "answers">>;

function buildContent({ report, answers, filters }: Readonly<CompanyReportData>): ReportContent {
	const { registrants, totalResponses } = report;
	const questions = totalResponses > 0 ? report.questions : [];
	const workInterest = questions.find(({ key, type }) => key === "want_to_work" && type === "yesNo");
	return {
		registrants: registrants && Object.keys(registrants).length > 0 ? registrants : undefined,
		ratings: questions.filter(({ type }) => type === "rating"),
		workInterest,
		choices: questions.filter(
			(question) => ["options", "yesNo"].includes(question.type) && question !== workInterest,
		),
		comments: groupAnswers(
			[...questions].sort((a, b) => Number(b.type === "text") - Number(a.type === "text")),
			answers.filter(({ visible }) => visible),
		),
		filters: labelFilters(filters, questions),
	};
}

function EmptyNote({
	report: { totalResponses, questions },
	content: { comments },
}: Readonly<Pick<CompanyReportData, "report"> & { content: ReportContent }>) {
	if (totalResponses === 0) return <p>Ingen tilbakemeldinger ble sendt inn.</p>;
	if (comments.length > 0 || questions.every(({ type }) => type !== "text")) return null;
	return <p>Ingen tekstsvar deles.</p>;
}

function hasTopic({ registrants, ...lists }: ReportContent, topic: ReportTopic) {
	return topic === "students" ? registrants !== undefined : lists[topic].length > 0;
}

function ExportButton({ report, answers }: ReportProps) {
	const [isExporting, setExporting] = useState(false);
	async function downloadCsv() {
		setExporting(true);
		try {
			const { buildFeedbackReportCsv } = await import("@workspace/shared/feedback/report-csv");
			const csv = buildFeedbackReportCsv(report, answers);
			const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
			const link = document.createElement("a");
			link.href = url;
			link.download = `rapport-bedriftspresentasjon-${getOsloDay(report.eventStart)}.csv`;
			link.click();
			setTimeout(() => URL.revokeObjectURL(url), 1000);
		} catch {
			toast.error("Kunne ikke eksportere rapporten. Prøv igjen.");
		} finally {
			setExporting(false);
		}
	}
	return (
		<Button
			type="button"
			variant="ghost"
			size="icon"
			title="Last ned CSV"
			aria-label="Last ned CSV"
			disabled={isExporting}
			onClick={() => void downloadCsv()}
		>
			<Download aria-hidden />
		</Button>
	);
}

function ReportHeader({ report, answers, allowExport }: ReportProps & { allowExport: boolean }) {
	const { companyLogoUrl, companyName, eventTitle } = report;
	return (
		<header>
			{companyLogoUrl && (
				<Image
					src={companyLogoUrl}
					alt={companyName}
					width={148}
					height={38}
					className="mb-3 h-9.5 w-37 object-contain object-left"
					unoptimized
				/>
			)}
			<div className="flex items-start justify-between gap-4">
				<Heading className="min-w-0 wrap-anywhere">{eventTitle}</Heading>
				<div className="flex flex-none items-center gap-2">
					{allowExport && <ExportButton report={report} answers={answers} />}
					<Image
						src={NavetLogo}
						alt="Navet"
						className="h-8 w-auto object-contain dark:brightness-0 dark:invert"
					/>
				</div>
			</div>
		</header>
	);
}

function useTopicFocus(topic: ReportTopic | null) {
	const containerRef = useRef<HTMLElement>(null);
	const previousTopic = useRef(topic);
	useEffect(() => {
		const closedTopic = previousTopic.current;
		if (closedTopic === topic) return;
		previousTopic.current = topic;
		const container = containerRef.current;
		if (topic) container?.scrollIntoView({ block: "start" });
		container
			?.querySelector<HTMLElement>(`[data-topic="${topic ?? closedTopic}"]`)
			?.focus({ preventScroll: topic !== null });
	}, [topic]);
	return containerRef;
}

export function FeedbackReportView({
	report,
	answers,
	filters,
	view: { topic, filterValues },
	onViewChange,
	className,
	allowExport = true,
}: Readonly<
	CompanyReportData & {
		view: ReportView;
		onViewChange: (view: ReportView) => void;
		className?: string;
		allowExport?: boolean;
	}
>) {
	const content = buildContent({ report, answers, filters });
	const openTopic = topic && hasTopic(content, topic) ? topic : null;
	const containerRef = useTopicFocus(openTopic);
	return (
		<article ref={containerRef} className={cn("@container scroll-mt-20 bg-card text-foreground", className)}>
			<div className="grid grid-cols-[minmax(0,1fr)] gap-8 p-5 @min-[521px]:p-8">
				{openTopic ? (
					<>
						<header className="grid justify-items-start gap-3">
							<Button
								type="button"
								variant="ghost"
								className="-ml-3 max-sm:min-h-11"
								onClick={() => onViewChange(CLOSED_VIEW)}
							>
								<ArrowLeft aria-hidden />
								Oversikt
							</Button>
							<Heading data-topic={openTopic} tabIndex={-1} className="outline-none">
								{REPORT_TOPICS[openTopic]}
							</Heading>
						</header>
						<ReportDetails
							topic={openTopic}
							content={content}
							filterValues={filterValues}
							onFilterChange={(nextValues) =>
								onViewChange({ topic: openTopic, filterValues: nextValues })
							}
						/>
					</>
				) : (
					<>
						<ReportHeader report={report} answers={answers} allowExport={allowExport} />
						<ReportOverview
							content={content}
							onOpen={(nextTopic) => onViewChange({ topic: nextTopic, filterValues: {} })}
						/>
						<EmptyNote report={report} content={content} />
					</>
				)}
			</div>
		</article>
	);
}
