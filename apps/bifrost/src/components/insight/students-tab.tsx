"use client";

import type { api } from "@workspace/backend/convex/api";
import { ratio, sameSemester, semesterCode, semesterName } from "@workspace/shared/insight";
import type { FunctionReturnType } from "convex/server";
import { INSIGHT_LIGHT_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { type Breakdown, Breakdowns, RowShell, Rows, Track } from "./bars";
import { FilterSelect } from "./filter-select";
import { formatNumber, formatPercent, formatRating, niceCeiling } from "./format";
import { trendColumns, useInsight } from "./insight-context";
import { DataTable } from "./insight-panel";
import { useSeasonActs } from "./season-acts";
import { TipMuted } from "./tooltip";
import { TrendPanel, TrendSvg, TrendTable } from "./trend-chart";

type StudentData = FunctionReturnType<typeof api.engagement.insight.students>;
type FeedbackEntry = StudentData["feedback"][number];

const DIST_SHADES = [
	"oklch(0.82 0.04 264)",
	"oklch(0.72 0.05 264)",
	"oklch(0.6 0.06 264)",
	"oklch(0.48 0.06 264)",
	"oklch(0.3667 0.0606 264.93)",
];

function averageRating(ratings: readonly number[]) {
	const answers = ratings.reduce((total, count) => total + count, 0);
	if (answers === 0) return null;
	return ratings.reduce((total, count, index) => total + count * (index + 1), 0) / answers;
}

function sumRatings(entries: readonly FeedbackEntry[]) {
	return [0, 1, 2, 3, 4].map((index) =>
		entries.reduce((total, entry) => total + (entry.ratings[index] ?? 0), 0),
	);
}

function RatingDistribution({ ratings }: Readonly<{ ratings: readonly number[] }>) {
	const total = ratings.reduce((sum, count) => sum + count, 0);
	if (total === 0) return null;
	return (
		<div className="pb-3">
			<div className="mx-4 flex h-5.5 gap-0.5 overflow-hidden rounded-[3px]">
				{ratings.map((count, index) => (
					<DistSegment key={DIST_SHADES[index]} count={count} total={total} index={index} />
				))}
			</div>
			<div className="text-muted-foreground mx-4 mt-1 flex gap-0.5 text-[11.5px]">
				{ratings.map((count, index) => (
					<span key={DIST_SHADES[index]} className="text-center" style={{ flex: count }}>
						{count / total > 0.05 ? index + 1 : ""}
					</span>
				))}
			</div>
		</div>
	);
}

import { useTip } from "./tooltip";

function DistSegment({
	count,
	total,
	index,
}: Readonly<{ count: number; total: number; index: number }>) {
	const tip = useTip();
	return (
		<i
			className="flex items-center justify-center text-[11.5px] not-italic outline-none hover:brightness-110 focus:brightness-110"
			style={{
				flex: count,
				background: DIST_SHADES[index],
				color: index < 2 ? "var(--foreground)" : "#fff",
			}}
			{...tip(
				<div>
					<b className="font-semibold">Svarte {index + 1}</b>
					<div>
						{count} av {formatNumber(total)} svar, {formatPercent(count / total)}
					</div>
				</div>,
			)}
		>
			{count / total > 0.08 ? count : ""}
		</i>
	);
}

function channelShares(entries: readonly FeedbackEntry[]) {
	const answered = entries.reduce((total, entry) => total + entry.answered, 0);
	const counts = new Map<string, number>();
	for (const entry of entries) {
		for (const [label, count] of entry.channels) {
			counts.set(label, (counts.get(label) ?? 0) + count);
		}
	}
	return { answered, counts };
}

export function StudentsTab({ data }: Readonly<{ data: StudentData }>) {
	const { semesters, scope, season, open, params } = useInsight();
	const seasonActs = useSeasonActs();
	const columns = trendColumns(semesters);
	const byCode = new Map(data.participation.map((entry) => [entry.code, entry]));
	const lastYear = data.lastYear;

	const distinct = {
		columns,
		series: [
			{
				key: "students",
				name: "Studenter påmeldt",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => byCode.get(column.code)?.students ?? null),
			},
		],
		bases: columns.map((column) => {
			const entry = byCode.get(column.code);
			return entry ? `${entry.events} arrangementer` : null;
		}),
		lastYear: lastYear ? { value: lastYear.students, name: lastYear.code } : null,
	};
	const repeatShare = (entry: { students: number; repeaters: number }) =>
		ratio(entry.repeaters, entry.students);
	const repeat = {
		columns,
		series: [
			{
				key: "repeat",
				name: "Flere arrangementer",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => {
					const entry = byCode.get(column.code);
					const share = entry ? repeatShare(entry) : null;
					return share === null ? null : share * 100;
				}),
			},
		],
		bases: columns.map((column) => {
			const entry = byCode.get(column.code);
			return entry ? `${entry.repeaters} av ${entry.students} studenter` : null;
		}),
		lastYear:
			lastYear && repeatShare(lastYear) !== null
				? { value: (repeatShare(lastYear) as number) * 100, name: lastYear.code }
				: null,
	};

	const feedbackByCode = new Map(data.feedback.map((entry) => [entry.code, entry]));
	const satisfaction = {
		columns,
		series: [
			{
				key: "satisfaction",
				name: "Fornøydhet",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => {
					const entry = feedbackByCode.get(column.code);
					return entry ? averageRating(entry.ratings) : null;
				}),
			},
		],
		bases: columns.map((column) => {
			const entry = feedbackByCode.get(column.code);
			if (!entry) return null;
			const answers = entry.ratings.reduce((total, count) => total + count, 0);
			return answers === 0
				? null
				: `${formatNumber(answers)} svar fra ${entry.events} arrangementer`;
		}),
		lastYear:
			data.feedbackLastYear && averageRating(data.feedbackLastYear.ratings) !== null
				? {
						value: averageRating(data.feedbackLastYear.ratings) as number,
						name: data.feedbackLastYear.code,
					}
				: null,
	};
	const scopeFeedback =
		scope === "all"
			? data.feedback
			: data.feedback.filter((entry) => entry.code === semesterCode(scope));
	const ratings = sumRatings(scopeFeedback);
	const hasSatisfaction = satisfaction.series[0]?.values.some((value) => value !== null);

	const reachScope = scope !== "all" && sameSemester(scope, open);
	const cohortRows = new Map<string, { registered: number; population: number }>();
	for (const entry of data.reach) {
		const current = cohortRows.get(entry.cohort) ?? { registered: 0, population: 0 };
		cohortRows.set(entry.cohort, {
			registered: current.registered + entry.registered,
			population: current.population + entry.population,
		});
	}
	const kull = params.get("kull");
	const programRows = new Map<string, { registered: number; population: number }>();
	for (const entry of data.reach) {
		if (kull && entry.cohort !== kull) continue;
		const current = programRows.get(entry.program) ?? { registered: 0, population: 0 };
		programRows.set(entry.program, {
			registered: current.registered + entry.registered,
			population: current.population + entry.population,
		});
	}
	const reachBreakdown = (
		key: string,
		title: string,
		rows: Map<string, { registered: number; population: number }>,
		acts?: React.ReactNode,
	): Breakdown | null => {
		const list = [...rows].sort(
			key === "program"
				? (a, b) =>
						(ratio(b[1].registered, b[1].population) ?? 0) -
						(ratio(a[1].registered, a[1].population) ?? 0)
				: () => 0,
		);
		if (list.length === 0) return null;
		return {
			key,
			title,
			acts,
			keepActs: key === "program" && kull !== null,
			body: (
				<Rows>
					{list.map(([label, { registered, population }]) => (
						<RowShell
							key={label}
							label={label}
							value={formatPercent(ratio(registered, population) ?? 0)}
							tip={
								<div>
									<b className="font-semibold">{label}</b>
									<div>
										{registered} av {population} studenter meldte seg på
									</div>
									<TipMuted>Av studenter registrert i Bifrost</TipMuted>
								</div>
							}
						>
							<Track width={ratio(registered, population) ?? 0} height={12} />
						</RowShell>
					))}
				</Rows>
			),
			table: (
				<DataTable
					head={[
						{ label: title },
						{ label: "Andel", right: true },
						{ label: "Påmeldt", right: true },
						{ label: "Registrert i Bifrost", right: true },
					]}
					rows={list.map(([label, { registered, population }]) => [
						label,
						formatPercent(ratio(registered, population) ?? 0),
						registered,
						population,
					])}
				/>
			),
		};
	};

	const nowEntries =
		scope === "all"
			? data.feedback.slice(-4)
			: data.feedback.filter((entry) => entry.code === semesterCode(scope));
	const beforeEntries =
		scope === "all"
			? data.feedback.slice(-8, -4)
			: data.feedback.filter(
					(entry) =>
						entry.code ===
						`${semesterCode(scope).charAt(0)}${String(Number(semesterCode(scope).slice(1)) - 1).padStart(2, "0")}`,
				);
	const now = channelShares(nowEntries);
	const before = channelShares(beforeEntries);
	const channelLabels = [...now.counts.keys()]
		.sort((a, b) => (now.counts.get(b) ?? 0) - (now.counts.get(a) ?? 0))
		.slice(0, 8);
	const nowName = scope === "all" ? "Siste fire semestre" : semesterName(scope);
	const beforeName = scope === "all" ? "De fire før" : "Samme semester året før";
	const channelBreakdown: Breakdown | null =
		channelLabels.length === 0
			? null
			: {
					key: "kanal",
					title: "Hvor fikk de som svarte, vite om arrangementet?",
					legend: [
						{ name: nowName, color: PRIMARY_SERIES_COLOR },
						{ name: beforeName, color: INSIGHT_LIGHT_COLOR },
					],
					body: (
						<Rows>
							{channelLabels.map((label) => {
								const current = ratio(now.counts.get(label) ?? 0, now.answered) ?? 0;
								const earlier =
									before.answered > 0
										? (ratio(before.counts.get(label) ?? 0, before.answered) ?? 0)
										: null;
								return (
									<RowShell
										key={label}
										label={label}
										value={formatPercent(current)}
										tip={
											<div>
												<b className="font-semibold">{label}</b>
												<div>
													{nowName}: {formatPercent(current)} av {formatNumber(now.answered)} svar
												</div>
												<div>
													{beforeName}: {earlier === null ? "Ikke målt" : formatPercent(earlier)}
												</div>
												<TipMuted>Hver kan velge flere</TipMuted>
											</div>
										}
									>
										<div className="grid gap-[3px]">
											<Track width={current * 2} height={8} />
											<Track width={(earlier ?? 0) * 2} height={8} color={INSIGHT_LIGHT_COLOR} />
										</div>
									</RowShell>
								);
							})}
						</Rows>
					),
					table: (
						<DataTable
							head={[
								{ label: "Kanal" },
								{ label: nowName, right: true },
								{ label: beforeName, right: true },
							]}
							rows={channelLabels.map((label) => [
								label,
								formatPercent(ratio(now.counts.get(label) ?? 0, now.answered) ?? 0),
								before.answered > 0
									? formatPercent(ratio(before.counts.get(label) ?? 0, before.answered) ?? 0)
									: "Ikke målt",
							])}
						/>
					),
				};

	const satisfactionBreakdown: Breakdown | null = hasSatisfaction
		? {
				key: "fornoydhet",
				title: "Fornøydhet per semester, 1 til 5",
				body: (
					<>
						<TrendSvg
							data={satisfaction}
							min={3}
							max={5}
							format={formatRating}
							selectedCode={scope === "all" ? null : semesterCode(scope)}
							season={season}
							half
							height={200}
						/>
						<RatingDistribution ratings={ratings} />
					</>
				),
				table: (
					<>
						<TrendTable
							data={satisfaction}
							format={formatRating}
							season={season}
							lastYearLabel="Samme dato i fjor"
						/>
						<DataTable
							head={[
								{ label: "Svar" },
								{ label: "Antall", right: true },
								{ label: "Andel", right: true },
							]}
							rows={ratings.map((count, index) => [
								index + 1,
								count,
								formatPercent(
									ratio(
										count,
										ratings.reduce((a, b) => a + b, 0),
									) ?? 0,
								),
							])}
						/>
					</>
				),
			}
		: null;

	const items = [
		reachScope ? reachBreakdown("kull", "Andel av kullet som meldte seg på", cohortRows) : null,
		reachScope
			? reachBreakdown(
					"program",
					"Andel av studieprogrammet som meldte seg på",
					programRows,
					<FilterSelect
						label="Kull"
						value={kull}
						options={[
							{ value: null, label: "Alle kull" },
							...[...cohortRows.keys()].map((label) => ({ value: label, label })),
						]}
						onChange={(value) => params.update({ kull: value })}
					/>,
				)
			: null,
		satisfactionBreakdown,
		channelBreakdown,
	];

	return (
		<>
			<div className="grid gap-4 md:grid-cols-2">
				<TrendPanel
					title="Studenter påmeldt minst én gang per semester"
					kind="bar"
					data={distinct}
					max={niceCeiling(
						Math.max(
							1,
							...(distinct.series[0]?.values ?? []).map((value) => value ?? 0),
							lastYear?.students ?? 0,
						) * 1.1,
						100,
					)}
					format={formatNumber}
					selectedCode={scope === "all" ? null : semesterCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
					{...seasonActs}
				/>
				<TrendPanel
					title="Andel som meldte seg på mer enn ett arrangement"
					data={repeat}
					min={0}
					max={niceCeiling(
						Math.max(10, ...(repeat.series[0]?.values ?? []).map((value) => value ?? 0)) + 5,
						10,
					)}
					format={(value) => `${Math.round(value)} %`}
					selectedCode={scope === "all" ? null : semesterCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
			</div>
			<Breakdowns items={items} by={params.get("by")} onBy={(by) => params.update({ by })} />
		</>
	);
}
