import { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { Fold } from "@workspace/ui/components/fold";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";
import { Answer } from "@/components/assistant/answer";

type Report = FunctionReturnType<typeof api.assistant.reports.list>["reports"][number];

const REPORTED_AT_PATTERN = `${DATE_PATTERNS.shortDateWithYear}, ${DATE_PATTERNS.time}`;

function ReportItem({ report, isHandled }: Readonly<{ report: Report; isHandled: boolean }>) {
	const setHandled = useMutation(api.assistant.reports.setHandled);
	const { isPending, run } = useAsyncAction(toast.error);
	const { reportId, reportedAt, comment, question, ...answer } = report;
	return (
		<Box as="li" className="grid grid-cols-1 gap-3 p-4 text-sm">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<p className="text-muted-foreground">
					Meldt {formatOsloDate(reportedAt, REPORTED_AT_PATTERN)}
				</p>
				<Button
					variant="outline"
					size="sm"
					disabled={isPending}
					onClick={() =>
						void run(
							() => setHandled({ reportId, isHandled: !isHandled }),
							undefined,
							"Fikk ikke lagret. Prøv igjen.",
						)
					}
				>
					{isHandled ? "Åpne igjen" : "Merk som ferdig"}
				</Button>
			</div>
			<dl className="grid gap-3 [&_dd]:wrap-anywhere [&_dd]:whitespace-pre-wrap [&_dt]:text-caption [&_dt]:text-muted-foreground">
				{comment && (
					<div>
						<dt>Hva er feil</dt>
						<dd>{comment}</dd>
					</div>
				)}
				<div>
					<dt>Spørsmål</dt>
					<dd>{question}</dd>
				</div>
			</dl>
			<Fold variant="inline" title="Se svaret">
				<div className="pt-2 text-foreground">
					<Answer answer={answer} />
				</div>
			</Fold>
		</Box>
	);
}

export function ReportList({ isHandled }: Readonly<{ isHandled: boolean }>) {
	const result = useQuery(api.assistant.reports.list, { isHandled });
	if (!result)
		return (
			<div className="grid gap-3">
				<output className="sr-only">Laster meldte feil</output>
				<Skeleton className="h-36" />
				<Skeleton className="h-36" />
			</div>
		);
	const { reports, hasMore } = result;
	if (reports.length === 0)
		return (
			<EmptyState>
				{isHandled ? "Ingen meldinger er merket som ferdige." : "Ingen åpne meldinger."}
			</EmptyState>
		);
	return (
		<div className="grid grid-cols-1 gap-3">
			<ul className="grid grid-cols-1 gap-3">
				{reports.map((report) => (
					<ReportItem key={report.reportId} report={report} isHandled={isHandled} />
				))}
			</ul>
			{hasMore && (
				<p className="text-sm text-muted-foreground">Bare de {reports.length} nyeste vises her.</p>
			)}
		</div>
	);
}
