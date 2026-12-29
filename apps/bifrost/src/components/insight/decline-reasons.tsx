"use client";

import {
	DECLINE_REASON_START,
	type DeclineCounts,
	formatInsightSemester,
	formatSemesterCode,
	getSemesterOrder,
	parseSemesterCode,
	type SemesterDeclines,
	type SemesterScope,
	sumDeclines,
} from "@workspace/shared/insight";
import {
	DECLINE_REASON_LABELS,
	DECLINE_REASONS,
	type DeclineReason,
} from "@workspace/shared/semester/labels";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { cn } from "@workspace/ui/lib/utils";
import { PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { type Breakdown, RowShell, Rows } from "./bars";
import { InsightTable } from "./insight-panel";
import { TipMuted } from "./tooltip";

const REASON_LABELS: Record<DeclineReason, string> = {
	...DECLINE_REASON_LABELS,
	no_capacity: "Bedriften har ikke kapasitet",
};

type DeclineRow = {
	key: string;
	label: string;
	known: boolean;
	count: (counts: DeclineCounts) => number;
};

const REASON_ROWS: readonly DeclineRow[] = DECLINE_REASONS.map((reason) => ({
	key: reason,
	label: REASON_LABELS[reason],
	known: true,
	count: (counts) => counts.reasons[reason],
}));

const UNKNOWN_ROW: DeclineRow = {
	key: "unknown",
	label: "Ingen grunn registrert",
	known: false,
	count: (counts) => counts.withoutReason,
};

function listVisibleRows(total: DeclineCounts) {
	const hasReason = REASON_ROWS.some((row) => row.count(total) > 0);
	return [...(hasReason ? REASON_ROWS : []), ...(total.withoutReason > 0 ? [UNKNOWN_ROW] : [])];
}

function sortNewestSemesters(semesters: readonly SemesterDeclines[]) {
	return semesters
		.flatMap((counts) => {
			const semester = parseSemesterCode(counts.code);
			return semester ? [{ counts, semester }] : [];
		})
		.sort((a, b) => getSemesterOrder(b.semester) - getSemesterOrder(a.semester));
}

function CompanyDots({ count, known }: Readonly<{ count: number; known: boolean }>) {
	return (
		<div aria-hidden className="flex flex-wrap gap-1">
			{Array.from({ length: count }, (_, index) => `dot-${index}`).map((key) => (
				<i
					key={key}
					className={cn("size-3 rounded-full", !known && "border-2")}
					style={
						known ? { background: PRIMARY_SERIES_COLOR } : { borderColor: PRIMARY_SERIES_COLOR }
					}
				/>
			))}
		</div>
	);
}

export function declineBreakdown(
	{ semesters: declines, complete }: { semesters: readonly SemesterDeclines[]; complete: boolean },
	scope: SemesterScope,
): Breakdown {
	const all = scope === "all";
	const scopedDeclines = all
		? declines
		: declines.filter((entry) => entry.code === formatSemesterCode(scope));
	const total = sumDeclines(scopedDeclines);
	const rows = listVisibleRows(total);
	const semesters = sortNewestSemesters(scopedDeclines);
	const title = all
		? "Hvorfor takket bedrifter nei til bedpres?"
		: `Hvorfor takket bedrifter nei til bedpres ${formatInsightSemester(scope).toLowerCase()}?`;
	const incomplete = !complete && (
		<p className="px-4 pb-4 max-md:px-3">
			Bare de nyeste avslagene er med, så eldre semestre kan mangle noen.
		</p>
	);
	if (rows.length === 0) {
		return {
			key: "takket-nei",
			title,
			body: (
				<>
					<p className="px-4 pt-1 pb-4 max-md:px-3">Vi har ikke registrert at noen takket nei.</p>
					{incomplete}
				</>
			),
			table: null,
		};
	}
	const companies = rows.reduce((sum, row) => sum + row.count(total), 0);
	return {
		key: "takket-nei",
		title,
		legend: [
			{
				name: all ? "Én bedrift i ett semester" : "Én bedrift",
				color: PRIMARY_SERIES_COLOR,
				mark: rows.some((row) => row.known) ? "dot" : "hollow",
			},
		],
		body: (
			<>
				<Rows>
					{rows.map((row) => (
						<RowShell
							key={row.key}
							label={row.label}
							value={<span className="font-semibold">{row.count(total)}</span>}
							tip={
								<div>
									<b className="font-semibold">{row.label}</b>
									{all &&
										semesters
											.filter(({ counts }) => row.count(counts) > 0)
											.map(({ counts, semester }) => (
												<div key={counts.code}>
													{formatInsightSemester(semester)}: {row.count(counts)}
												</div>
											))}
									<div>
										<TipMuted>
											{row.count(total)} av {companies} som takket nei
										</TipMuted>
									</div>
								</div>
							}
						>
							<CompanyDots count={row.count(total)} known={row.known} />
						</RowShell>
					))}
				</Rows>
				{total.beforeReasons > 0 && (
					<p className="px-4 pb-4 max-md:px-3">
						Vi begynte å lagre grunnen{" "}
						{formatOsloDate(DECLINE_REASON_START, DATE_PATTERNS.numericDate)}. For dem som takket
						nei før det, vet vi ikke hvorfor.
					</p>
				)}
				{incomplete}
			</>
		),
		table: (
			<InsightTable
				head={[
					{ label: "Grunn" },
					...(all
						? semesters.map(({ semester }) => ({
								label: formatInsightSemester(semester),
								right: true,
							}))
						: []),
					{ label: all ? "Sammen" : "Bedrifter", right: true },
				]}
				rows={rows.map((row) => [
					row.label,
					...(all ? semesters.map(({ counts }) => row.count(counts)) : []),
					row.count(total),
				])}
			/>
		),
	};
}
