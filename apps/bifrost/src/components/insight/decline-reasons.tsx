"use client";

import {
	DECLINE_REASON_START,
	type DeclineCounts,
	formatInsightSemester,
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
import { DATE_PATTERNS, formatOsloDate, formatSemesterCode } from "@workspace/shared/time";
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
	isKnown: boolean;
	count: (counts: DeclineCounts) => number;
};

const REASON_ROWS: readonly DeclineRow[] = DECLINE_REASONS.map((reason) => ({
	key: reason,
	label: REASON_LABELS[reason],
	isKnown: true,
	count: (counts) => counts.reasons[reason],
}));

const UNKNOWN_ROW: DeclineRow = {
	key: "unknown",
	label: "Ingen grunn registrert",
	isKnown: false,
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

function CompanyDots({ count, isKnown }: Readonly<{ count: number; isKnown: boolean }>) {
	return (
		<div aria-hidden className="flex flex-wrap gap-1">
			{Array.from({ length: count }, (_, index) => `dot-${index}`).map((key) => (
				<i
					key={key}
					className={cn("size-3 rounded-full", !isKnown && "border-2")}
					style={
						isKnown ? { background: PRIMARY_SERIES_COLOR } : { borderColor: PRIMARY_SERIES_COLOR }
					}
				/>
			))}
		</div>
	);
}

export function buildDeclineBreakdown(
	{ semesters: declines, complete }: { semesters: readonly SemesterDeclines[]; complete: boolean },
	scope: SemesterScope,
): Breakdown {
	const isAllScope = scope === "all";
	const scopedDeclines = isAllScope
		? declines
		: declines.filter((entry) => entry.code === formatSemesterCode(scope));
	const total = sumDeclines(scopedDeclines);
	const rows = listVisibleRows(total);
	const semesters = sortNewestSemesters(scopedDeclines);
	const title = isAllScope
		? "Hvorfor takket bedrifter nei til bedpres?"
		: `Hvorfor takket bedrifter nei til bedpres ${formatInsightSemester(scope).toLowerCase()}?`;
	const incompleteNote = !complete && (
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
					{incompleteNote}
				</>
			),
			table: null,
		};
	}
	const companyCount = rows.reduce((sum, row) => sum + row.count(total), 0);
	return {
		key: "takket-nei",
		title,
		legend: [
			{
				name: isAllScope ? "Én bedrift i ett semester" : "Én bedrift",
				color: PRIMARY_SERIES_COLOR,
				mark: rows.some((row) => row.isKnown) ? "dot" : "hollow",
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
									{isAllScope &&
										semesters
											.filter(({ counts }) => row.count(counts) > 0)
											.map(({ counts, semester }) => (
												<div key={counts.code}>
													{formatInsightSemester(semester)}: {row.count(counts)}
												</div>
											))}
									<div>
										<TipMuted>
											{row.count(total)} av {companyCount} som takket nei
										</TipMuted>
									</div>
								</div>
							}
						>
							<CompanyDots count={row.count(total)} isKnown={row.isKnown} />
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
				{incompleteNote}
			</>
		),
		table: (
			<InsightTable
				headings={[
					{ label: "Grunn" },
					...(isAllScope
						? semesters.map(({ semester }) => ({
								label: formatInsightSemester(semester),
								isRightAligned: true,
							}))
						: []),
					{ label: isAllScope ? "Sammen" : "Bedrifter", isRightAligned: true },
				]}
				rows={rows.map((row) => [
					row.label,
					...(isAllScope ? semesters.map(({ counts }) => row.count(counts)) : []),
					row.count(total),
				])}
			/>
		),
	};
}
