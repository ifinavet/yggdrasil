"use client";

import type { api } from "@workspace/backend/convex/api";
import {
	mergeCounts,
	type SemesterScope,
	semesterCode,
	shortProgramName,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import type { FunctionReturnType } from "convex/server";
import { INSIGHT_LIGHT_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { type Breakdown, RowShell, Rows, Track } from "./bars";
import { formatShare, niceCeiling } from "./format";
import { scopeCode, useInsight } from "./insight-context";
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
	const totals = columns.map(({ code }) => {
		const periods = admissions.filter((entry) => entry.code === code);
		if (periods.length === 0) return null;
		return {
			applications: periods.reduce((total, entry) => total + entry.applications, 0),
			accepted: periods.reduce((total, entry) => total + entry.accepted, 0),
		};
	});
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
			}}
			max={niceCeiling(Math.max(1, ...totals.map((entry) => entry?.applications ?? 0)) * 1.1, 10)}
			format={formatCount}
			selectedCode={scopeCode(scope)}
			season={season}
		/>
	);
}

export function applicantBreakdowns(admissions: Admissions, scope: SemesterScope): Breakdown[] {
	const shown =
		scope === "all" ? admissions : admissions.filter((entry) => entry.code === semesterCode(scope));
	return APPLICANT_BREAKDOWNS.flatMap(({ field, title, label }) => {
		const rows = mergeCounts(shown.map((entry) => entry[field])).map(({ label: name, count }) => ({
			label: field === "programs" ? shortProgramName(name) : name,
			count,
		}));
		if (rows.length === 0) return [];
		const total = rows.reduce((sum, { count }) => sum + count, 0);
		return [
			{
				key: `applicants-${field}`,
				title,
				body: (
					<Rows>
						{rows.map((row) => (
							<RowShell
								key={row.label}
								label={row.label}
								value={formatShare(row.count / total)}
								tip={
									<div>
										<b className="font-semibold">{row.label}</b>
										<div>
											{formatCount(row.count)} av {formatCount(total)} søkere
										</div>
									</div>
								}
							>
								<Track width={row.count / total} height={12} />
							</RowShell>
						))}
					</Rows>
				),
				table: (
					<InsightTable
						head={[{ label }, { label: "Andel", right: true }, { label: "Søkere", right: true }]}
						rows={rows.map((row) => [row.label, formatShare(row.count / total), row.count])}
					/>
				),
			},
		];
	});
}
