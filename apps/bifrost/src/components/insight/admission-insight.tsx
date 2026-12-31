"use client";

import type { api } from "@workspace/backend/convex/api";
import {
	formatShare,
	formatShortProgramName,
	mergeCounts,
	type SemesterScope,
	sumAdmissions,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { formatSemesterCode } from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";
import { INSIGHT_LIGHT_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { BarList, type Breakdown } from "./bars";
import { calculateCeiling } from "./format";
import { getScopeCode, useInsight } from "./insight-context";
import { InsightTable } from "./insight-panel";
import { type TrendColumn, TrendPanel } from "./trend-chart";

type Admissions = FunctionReturnType<typeof api.engagement.insight.students>["admissions"];

const APPLICANT_BREAKDOWNS = [
	{ field: "cohorts", title: "Hvilke kull søker seg til Navet?", label: "Kull" },
	{
		field: "programs",
		title: "Hvilke studieprogram søker seg til Navet?",
		label: "Studieprogram",
	},
	{ field: "groups", title: "Hvilke arbeidsgrupper vil søkerne til?", label: "Arbeidsgruppe" },
] as const;

export function AdmissionTrend({
	admissions,
	columns,
}: Readonly<{ admissions: Admissions; columns: readonly TrendColumn[] }>) {
	const { scope, season } = useInsight();
	const totals = columns.map(({ code }) =>
		sumAdmissions(admissions.filter((entry) => entry.code === code)),
	);
	if (totals.every((entry) => entry === null)) return null;
	return (
		<TrendPanel
			title="Hvor mange søker seg til Navet?"
			kind="bar"
			data={{
				columns,
				series: [
					{
						key: "applications",
						name: "Søkte",
						color: PRIMARY_SERIES_COLOR,
						values: totals.map((entry) => entry?.applications ?? null),
					},
					{
						key: "accepted",
						name: "Takket ja til plass",
						color: INSIGHT_LIGHT_COLOR,
						values: totals.map((entry) => entry?.accepted ?? null),
					},
				],
				basisLabels: totals.map((entry) =>
					entry?.accepted === null
						? "Hvor mange som takket ja, er skjult så ingen kan kjennes igjen"
						: null,
				),
			}}
			max={calculateCeiling(
				Math.max(1, ...totals.map((entry) => entry?.applications ?? 0)) * 1.1,
				10,
			)}
			format={formatCount}
			selectedCode={getScopeCode(scope)}
			season={season}
		/>
	);
}

export function buildApplicantBreakdowns(
	admissions: Admissions,
	scope: SemesterScope,
): Breakdown[] {
	const visibleEntries =
		scope === "all"
			? admissions
			: admissions.filter((entry) => entry.code === formatSemesterCode(scope));
	return APPLICANT_BREAKDOWNS.flatMap(({ field, title, label }) => {
		const rows = mergeCounts(visibleEntries.map((entry) => entry[field])).map(
			({ label: name, count }) => ({
				label: field === "programs" ? formatShortProgramName(name) : name,
				count,
			}),
		);
		if (rows.length === 0) return [];
		const total = rows.reduce((sum, { count }) => sum + count, 0);
		return [
			{
				key: `applicants-${field}`,
				title,
				body: (
					<BarList
						rows={rows.map((row) => ({
							label: row.label,
							value: formatShare(row.count / total),
							width: row.count / total,
							detail: (
								<div>
									{formatCount(row.count)} av {formatCount(total)} søkere
								</div>
							),
						}))}
					/>
				),
				table: (
					<InsightTable
						headings={[
							{ label },
							{ label: "Andel", isRightAligned: true },
							{ label: "Søkere", isRightAligned: true },
						]}
						rows={rows.map((row) => [row.label, formatShare(row.count / total), row.count])}
					/>
				),
			},
		];
	});
}
