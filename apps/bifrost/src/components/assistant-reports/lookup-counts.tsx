import { api } from "@workspace/backend/convex/api";
import { EmptyState } from "@workspace/ui/components/empty-state";
import { Panel } from "@workspace/ui/components/panel";
import { Skeleton } from "@workspace/ui/components/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import { formatToolCall } from "@/components/assistant/tool-calls";
import { STATS_CELL, STATS_HEAD } from "@/components/common/table-classes";

const NUMBER_CELL = "text-right tabular-nums";

const buildAnswerPhrase = (answers: number) =>
	answers === 1 ? "det siste svaret" : `de siste ${answers} svarene`;

export function LookupCounts() {
	const result = useQuery(api.assistant.reports.countLookups, {});
	if (!result) return <Skeleton className="h-48" />;
	const { answers, lookups } = result;
	if (lookups.length === 0)
		return (
			<EmptyState title="Oppslag uten resultat">
				{answers === 0
					? "Ingen har fått svar ennå."
					: `Alle oppslag i ${buildAnswerPhrase(answers)} ga resultat.`}
			</EmptyState>
		);
	return (
		<Panel
			title={<h2>Oppslag uten resultat</h2>}
			description={`Så mange ganger fant et oppslag ingenting eller feilet i ${buildAnswerPhrase(answers)}.`}
		>
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead className={STATS_HEAD}>Oppslag</TableHead>
						<TableHead className={cn(STATS_HEAD, NUMBER_CELL)}>Fant ingenting</TableHead>
						<TableHead className={cn(STATS_HEAD, NUMBER_CELL)}>Feilet</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{lookups.map(({ name, empty, failed }) => (
						<TableRow key={name}>
							<TableCell className={cn(STATS_CELL, "whitespace-normal")}>
								{formatToolCall({ name }, "finished")}
							</TableCell>
							<TableCell className={cn(STATS_CELL, NUMBER_CELL)}>{empty}</TableCell>
							<TableCell className={cn(STATS_CELL, NUMBER_CELL)}>{failed}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</Panel>
	);
}
