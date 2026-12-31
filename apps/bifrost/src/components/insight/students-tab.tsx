"use client";

import type { api } from "@workspace/backend/convex/api";
import {
	calculateAverageRating,
	calculateRatio,
	formatInsightSemester,
	formatRating,
	formatSemesterCode,
	formatShare,
	isSameSemester,
	sumRatings,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { BarTrack } from "@workspace/ui/components/bar-track";
import type { FunctionReturnType } from "convex/server";
import {
	INSIGHT_LIGHT_COLOR,
	PRIMARY_SERIES_COLOR,
	RATING_SHADES,
} from "@/components/common/chart-colors";
import { AdmissionTrend, buildApplicantBreakdowns } from "./admission-insight";
import { BarList, type Breakdown, Breakdowns, RowShell, Rows } from "./bars";
import { FilterSelect } from "./filter-select";
import {
	calculateCeiling,
	calculatePercentCeiling,
	calculateRatingFloor,
	formatWholePercent,
} from "./format";
import { buildTrendColumns, getScopeCode, useInsight } from "./insight-context";
import { InsightTable } from "./insight-panel";
import { ProgramReachPanel } from "./program-reach";
import { useSeasonFilter } from "./season-filter";
import { TipMuted, useTip } from "./tooltip";
import { buildTrendLegend, TrendPanel, TrendSvg, TrendTable } from "./trend-chart";

type StudentData = FunctionReturnType<typeof api.engagement.insight.students>;
type FeedbackEntry = StudentData["feedback"][number];

function RatingDistribution({ ratings }: Readonly<{ ratings: readonly number[] }>) {
	const total = ratings.reduce((sum, count) => sum + count, 0);
	if (total === 0) return null;
	return (
		<div className="pb-3">
			<div className="mx-4 flex h-5.5 gap-0.5 overflow-hidden rounded-[3px]">
				{ratings.map((count, index) => (
					<RatingSegment key={RATING_SHADES[index]} count={count} total={total} index={index} />
				))}
			</div>
			<div className="mx-4 mt-1 flex gap-0.5 text-xs text-muted-foreground">
				{ratings.map((count, index) => (
					<span key={RATING_SHADES[index]} className="text-center" style={{ flex: count }}>
						{count / total > 0.05 ? index + 1 : ""}
					</span>
				))}
			</div>
		</div>
	);
}

function RatingSegment({
	count,
	total,
	index,
}: Readonly<{ count: number; total: number; index: number }>) {
	const tip = useTip();
	return (
		<i
			className="flex items-center justify-center text-xs not-italic outline-none hover:brightness-110 focus:brightness-110"
			style={{
				flex: count,
				background: RATING_SHADES[index],
				color: index === 0 ? "var(--foreground)" : "var(--card)",
			}}
			{...tip(
				<div>
					<b className="font-semibold">Svarte {index + 1}</b>
					<div>
						{count} av {formatCount(total)} svar, {formatShare(count / total)}
					</div>
				</div>,
			)}
		>
			{count / total > 0.08 ? count : ""}
		</i>
	);
}

function countChannelAnswers(entries: readonly FeedbackEntry[]) {
	const answered = entries.reduce((total, entry) => total + entry.answered, 0);
	const counts = new Map<string, number>();
	for (const entry of entries) {
		for (const [label, count] of entry.channels) {
			counts.set(label, (counts.get(label) ?? 0) + count);
		}
	}
	return { answered, counts };
}

type Participation = StudentData["participation"][number];
type TrendColumns = ReturnType<typeof buildTrendColumns>;

function calculateRepeatShare(entry: { students: number; repeaters: number }) {
	return calculateRatio(entry.repeaters, entry.students);
}

function buildParticipationTrends(
	columns: TrendColumns,
	byCode: Map<string, Participation>,
	lastYear: StudentData["lastYear"],
) {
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
	const repeat = {
		columns,
		series: [
			{
				key: "repeat",
				name: "Flere arrangementer",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => {
					const entry = byCode.get(column.code);
					const share = entry ? calculateRepeatShare(entry) : null;
					return share === null ? null : share * 100;
				}),
			},
		],
		bases: columns.map((column) => {
			const entry = byCode.get(column.code);
			return entry ? `${entry.repeaters} av ${entry.students} studenter` : null;
		}),
		lastYear:
			lastYear && calculateRepeatShare(lastYear) !== null
				? { value: (calculateRepeatShare(lastYear) as number) * 100, name: lastYear.code }
				: null,
	};

	const arrivals = {
		columns,
		series: [
			{
				key: "first",
				name: "Første gang",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => byCode.get(column.code)?.first ?? null),
			},
			{
				key: "returning",
				name: "Har vært med før",
				color: INSIGHT_LIGHT_COLOR,
				values: columns.map((column) => {
					const entry = byCode.get(column.code);
					return entry && entry.first !== null ? entry.students - entry.first : null;
				}),
			},
		],
		bases: columns.map((column) => {
			const entry = byCode.get(column.code);
			return entry && entry.first !== null ? `${entry.students} studenter` : null;
		}),
		lastYear:
			lastYear && lastYear.first !== null
				? { value: lastYear.students, name: lastYear.code }
				: null,
	};
	return { distinct, repeat, arrivals };
}

function calculateWorkShare(entry: { workYes: number; workAnswers: number } | undefined) {
	const share = entry ? calculateRatio(entry.workYes, entry.workAnswers) : null;
	return share === null ? null : share * 100;
}

function buildFeedbackTrends(
	columns: TrendColumns,
	feedback: StudentData["feedback"],
	feedbackLastYear: StudentData["feedbackLastYear"],
) {
	const feedbackByCode = new Map(feedback.map((entry) => [entry.code, entry]));
	const workInterest = {
		columns,
		series: [
			{
				key: "work",
				name: "Kunne tenkt seg å jobbe der",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => calculateWorkShare(feedbackByCode.get(column.code))),
			},
		],
		bases: columns.map((column) => {
			const entry = feedbackByCode.get(column.code);
			return entry && entry.workAnswers > 0 ? `${formatCount(entry.workAnswers)} svar` : null;
		}),
		lastYear:
			calculateWorkShare(feedbackLastYear ?? undefined) === null
				? null
				: {
						value: calculateWorkShare(feedbackLastYear ?? undefined) as number,
						name: feedbackLastYear?.code ?? "",
					},
	};

	const satisfaction = {
		columns,
		series: [
			{
				key: "satisfaction",
				name: "Fornøydhet",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => {
					const entry = feedbackByCode.get(column.code);
					return entry ? calculateAverageRating(entry.ratings) : null;
				}),
			},
		],
		bases: columns.map((column) => {
			const entry = feedbackByCode.get(column.code);
			if (!entry) return null;
			const answers = entry.ratings.reduce((total, count) => total + count, 0);
			return answers === 0
				? null
				: `${formatCount(answers)} svar fra ${entry.events} arrangementer`;
		}),
		lastYear:
			feedbackLastYear && calculateAverageRating(feedbackLastYear.ratings) !== null
				? {
						value: calculateAverageRating(feedbackLastYear.ratings) as number,
						name: feedbackLastYear.code,
					}
				: null,
	};
	return { workInterest, satisfaction };
}

type ShareMeasure = {
	verb: string;
	baseLabel: string;
	countLabel: string;
	count: (entry: StudentData["reach"][number]) => number;
	base: (entry: StudentData["reach"][number]) => number;
};
const reachMeasure: ShareMeasure = {
	verb: "meldte seg på",
	baseLabel: "Studenter med profil",
	countLabel: "Påmeldt",
	count: (entry) => entry.registered,
	base: (entry) => entry.population,
};
const prikkMeasure: ShareMeasure = {
	verb: "fikk prikk",
	baseLabel: "Påmeldt",
	countLabel: "Fikk prikk",
	count: (entry) => entry.withPrikk,
	base: (entry) => entry.registered,
};

function collectReachRows(
	reach: StudentData["reach"],
	key: "cohort" | "program",
	measure: ShareMeasure,
	onlyKull: string | null,
) {
	const rows = new Map<string, { count: number; base: number }>();
	for (const entry of reach) {
		if (onlyKull && entry.cohort !== onlyKull) continue;
		const current = rows.get(entry[key]) ?? { count: 0, base: 0 };
		rows.set(entry[key], {
			count: current.count + measure.count(entry),
			base: current.base + measure.base(entry),
		});
	}
	return rows;
}

function buildReachBreakdown(
	key: string,
	title: string,
	measure: ShareMeasure,
	rows: Map<string, { count: number; base: number }>,
	controls?: React.ReactNode,
	alwaysShowControls = false,
): Breakdown | null {
	const list = [...rows].filter(([, { base }]) => base > 0);
	if (key.startsWith("program")) {
		list.sort(
			(a, b) =>
				(calculateRatio(b[1].count, b[1].base) ?? 0) - (calculateRatio(a[1].count, a[1].base) ?? 0),
		);
	}
	if (list.length === 0) return null;
	return {
		key,
		title,
		controls,
		alwaysShowControls,
		body: (
			<BarList
				rows={list.map(([label, { count, base }]) => ({
					label,
					value: formatShare(calculateRatio(count, base) ?? 0),
					width: calculateRatio(count, base) ?? 0,
					detail: (
						<>
							<div>
								{count} av {base} studenter {measure.verb}
							</div>
							<TipMuted>Av studenter med profil hos oss</TipMuted>
						</>
					),
				}))}
			/>
		),
		table: (
			<InsightTable
				head={[
					{ label: title },
					{ label: "Andel", right: true },
					{ label: measure.countLabel, right: true },
					{ label: measure.baseLabel, right: true },
				]}
				rows={list.map(([label, { count, base }]) => [
					label,
					formatShare(calculateRatio(count, base) ?? 0),
					count,
					base,
				])}
			/>
		),
	};
}

function buildPrikkTrends(columns: TrendColumns, semesters: StudentData["prikker"]["semesters"]) {
	const prikkByCode = new Map(semesters.map((entry) => [entry.code, entry]));
	const prikkTrend = {
		columns,
		series: [
			{
				key: "prikker",
				name: "Prikker",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => prikkByCode.get(column.code)?.prikker ?? null),
			},
		],
		bases: columns.map((column) => {
			const entry = prikkByCode.get(column.code);
			return entry ? `${entry.studentsWithPrikk} studenter` : null;
		}),
		lastYear: null,
	};
	const prikkShare = {
		columns,
		series: [
			{
				key: "prikkShare",
				name: "Fikk prikk",
				color: PRIMARY_SERIES_COLOR,
				values: columns.map((column) => {
					const entry = prikkByCode.get(column.code);
					const share = entry ? calculateRatio(entry.studentsWithPrikk, entry.students) : null;
					return share === null ? null : share * 100;
				}),
			},
		],
		bases: columns.map((column) => {
			const entry = prikkByCode.get(column.code);
			return entry ? `${entry.studentsWithPrikk} av ${entry.students} påmeldte studenter` : null;
		}),
		lastYear: null,
	};
	return { prikkTrend, prikkShare };
}

function buildEarlierPrikkBreakdown(
	earlierPrikk: StudentData["prikker"]["earlier"],
): Breakdown | null {
	if (!earlierPrikk || earlierPrikk.withEarlier + earlierPrikk.first === 0) return null;
	const total = earlierPrikk.withEarlier + earlierPrikk.first;
	const rows = [
		["Hadde prikk før", earlierPrikk.withEarlier],
		["Første prikk", earlierPrikk.first],
	] as const;
	return {
		key: "prikkFor",
		title: "Har de fått prikk før?",
		body: (
			<BarList
				rows={rows.map(([label, count]) => ({
					label,
					value: formatShare(count / total),
					width: count / total,
					detail: (
						<>
							<div>
								{count} av {total} studenter med prikk
							</div>
							<TipMuted>
								Prikker siden {formatOsloDate(earlierPrikk.measuredFrom, DATE_PATTERNS.numericDate)}
							</TipMuted>
						</>
					),
				}))}
			/>
		),
		table: (
			<InsightTable
				head={[
					{ label: "Fikk prikk før" },
					{ label: "Andel", right: true },
					{ label: "Studenter", right: true },
				]}
				rows={rows.map(([label, count]) => [label, formatShare(count / total), count])}
			/>
		),
	};
}

function getPreviousYearCode(code: string) {
	return `${code.charAt(0)}${String(Number(code.slice(1)) - 1).padStart(2, "0")}`;
}

function buildChannelBreakdown(
	feedback: StudentData["feedback"],
	scope: ReturnType<typeof useInsight>["scope"],
): Breakdown | null {
	const nowEntries =
		scope === "all"
			? feedback.slice(-4)
			: feedback.filter((entry) => entry.code === formatSemesterCode(scope));
	const beforeEntries =
		scope === "all"
			? feedback.slice(-8, -4)
			: feedback.filter((entry) => entry.code === getPreviousYearCode(formatSemesterCode(scope)));
	const now = countChannelAnswers(nowEntries);
	const previousShares = countChannelAnswers(beforeEntries);
	const channelLabels = [...now.counts.keys()]
		.sort((a, b) => (now.counts.get(b) ?? 0) - (now.counts.get(a) ?? 0))
		.slice(0, 8);
	const channelShares = channelLabels.flatMap((label) => [
		calculateRatio(now.counts.get(label) ?? 0, now.answered) ?? 0,
		calculateRatio(previousShares.counts.get(label) ?? 0, previousShares.answered) ?? 0,
	]);
	const channelScale = Math.max(0.01, ...channelShares);
	const nowName = scope === "all" ? "Siste fire semestre" : formatInsightSemester(scope);
	const beforeName = scope === "all" ? "De fire før" : "Samme semester året før";
	if (channelLabels.length === 0) return null;
	return {
		key: "kanal",
		title: "Hvor hørte de om arrangementet?",
		legend: [
			{ name: nowName, color: PRIMARY_SERIES_COLOR },
			{ name: beforeName, color: INSIGHT_LIGHT_COLOR },
		],
		body: (
			<Rows>
				{channelLabels.map((label) => {
					const current = calculateRatio(now.counts.get(label) ?? 0, now.answered) ?? 0;
					const earlier =
						previousShares.answered > 0
							? (calculateRatio(previousShares.counts.get(label) ?? 0, previousShares.answered) ??
								0)
							: null;
					return (
						<RowShell
							key={label}
							label={label}
							value={formatShare(current)}
							tip={
								<div>
									<b className="font-semibold">{label}</b>
									<div>
										{nowName}: {formatShare(current)} av {formatCount(now.answered)} svar
									</div>
									<div>
										{beforeName}: {earlier === null ? "Ikke målt" : formatShare(earlier)}
									</div>
									<TipMuted>Hver kan velge flere</TipMuted>
								</div>
							}
						>
							<div className="grid gap-[3px]">
								<BarTrack width={current / channelScale} height={8} />
								<BarTrack
									width={(earlier ?? 0) / channelScale}
									height={8}
									color={INSIGHT_LIGHT_COLOR}
								/>
							</div>
						</RowShell>
					);
				})}
			</Rows>
		),
		table: (
			<InsightTable
				head={[
					{ label: "Kanal" },
					{ label: nowName, right: true },
					{ label: beforeName, right: true },
				]}
				rows={channelLabels.map((label) => [
					label,
					formatShare(calculateRatio(now.counts.get(label) ?? 0, now.answered) ?? 0),
					previousShares.answered > 0
						? formatShare(
								calculateRatio(previousShares.counts.get(label) ?? 0, previousShares.answered) ?? 0,
							)
						: "Ikke målt",
				])}
			/>
		),
	};
}

function buildSatisfactionBreakdown(
	satisfactionByProduct: StudentData["satisfactionByProduct"],
	scope: ReturnType<typeof useInsight>["scope"],
): Breakdown | null {
	const productRatings = new Map<string, number[]>();
	for (const entry of satisfactionByProduct) {
		if (scope !== "all" && entry.code !== formatSemesterCode(scope)) continue;
		const current = productRatings.get(entry.product) ?? [0, 0, 0, 0, 0];
		productRatings.set(
			entry.product,
			current.map((count, index) => count + (entry.ratings[index] ?? 0)),
		);
	}
	const productSatisfaction = [...productRatings]
		.flatMap(([product, counts]) => {
			const average = calculateAverageRating(counts);
			return average === null
				? []
				: [{ product, average, answers: counts.reduce((total, count) => total + count, 0) }];
		})
		.sort((a, b) => a.product.localeCompare(b.product, "nb"));
	if (productSatisfaction.length === 0) return null;
	return {
		key: "fornoydhetProdukt",
		title: "Hvilke arrangementer er de mest fornøyd med, fra 1 til 5?",
		body: (
			<BarList
				rows={productSatisfaction.map((row) => ({
					label: row.product,
					value: formatRating(row.average),
					width: (row.average - 1) / 4,
					detail: (
						<>
							<div>{formatRating(row.average)} av 5</div>
							<TipMuted>{formatCount(row.answers)} svar</TipMuted>
						</>
					),
				}))}
			/>
		),
		table: (
			<InsightTable
				head={[
					{ label: "Produkt" },
					{ label: "Fornøydhet", right: true },
					{ label: "Svar", right: true },
				]}
				rows={productSatisfaction.map((row) => [
					row.product,
					formatRating(row.average),
					formatCount(row.answers),
				])}
			/>
		),
	};
}

export function StudentsTab({ data }: Readonly<{ data: StudentData }>) {
	const { semesters, scope, season, running, open, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const columns = buildTrendColumns(semesters, running);
	const participationByCode = new Map(data.participation.map((entry) => [entry.code, entry]));
	const lastYear = data.lastYear;

	const { distinct, repeat, arrivals } = buildParticipationTrends(
		columns,
		participationByCode,
		lastYear,
	);
	const { workInterest, satisfaction } = buildFeedbackTrends(
		columns,
		data.feedback,
		data.feedbackLastYear,
	);
	const scopeFeedback =
		scope === "all"
			? data.feedback
			: data.feedback.filter((entry) => entry.code === formatSemesterCode(scope));
	const ratings = sumRatings(scopeFeedback);
	const hasSatisfaction = satisfaction.series[0]?.values.some((value) => value !== null);

	const reachScope = scope !== "all" && isSameSemester(scope, open);
	const cohortRows = collectReachRows(data.reach, "cohort", reachMeasure, null);
	const chosenKull = params.get("kull");
	const kull = chosenKull !== null && cohortRows.has(chosenKull) ? chosenKull : null;
	const kullSelect = (
		<FilterSelect
			label="Kull"
			value={kull}
			options={[
				{ value: null, label: "Alle kull" },
				...[...cohortRows.keys()].map((label) => ({ value: label, label })),
			]}
			onChange={(value) => params.update({ kull: value })}
		/>
	);

	const { prikkTrend, prikkShare } = buildPrikkTrends(columns, data.prikker.semesters);
	const earlierBreakdown = reachScope ? buildEarlierPrikkBreakdown(data.prikker.earlier) : null;

	const channelBreakdown = buildChannelBreakdown(data.feedback, scope);

	const satisfactionBreakdown: Breakdown | null = hasSatisfaction
		? {
				key: "fornoydhet",
				title: "Hvor fornøyde er studentene, fra 1 til 5?",
				legend: [
					...buildTrendLegend(satisfaction, { season }),
					...RATING_SHADES.map((color, index) => ({
						name: `Svar ${index + 1}`,
						color,
					})),
				],
				body: (
					<>
						<TrendSvg
							data={satisfaction}
							min={calculateRatingFloor(satisfaction.series.flatMap(({ values }) => values))}
							max={5}
							format={formatRating}
							selectedCode={getScopeCode(scope)}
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
						<InsightTable
							head={[
								{ label: "Svar" },
								{ label: "Antall", right: true },
								{ label: "Andel", right: true },
							]}
							rows={ratings.map((count, index) => [
								index + 1,
								count,
								formatShare(
									calculateRatio(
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

	const productBreakdown = buildSatisfactionBreakdown(data.satisfactionByProduct, scope);

	const items = [
		...(reachScope
			? [
					buildReachBreakdown("kull", "Hvilke kull når vi?", reachMeasure, cohortRows),
					buildReachBreakdown(
						"kullPrikk",
						"Hvilke kull får prikk?",
						prikkMeasure,
						collectReachRows(data.reach, "cohort", prikkMeasure, null),
					),
					buildReachBreakdown(
						"programPrikk",
						"Hvilke studieprogram får prikk?",
						prikkMeasure,
						collectReachRows(data.reach, "program", prikkMeasure, kull),
						kullSelect,
						kull !== null,
					),
				]
			: []),
		earlierBreakdown,
		satisfactionBreakdown,
		productBreakdown,
		channelBreakdown,
		...buildApplicantBreakdowns(data.admissions, scope),
	];

	return (
		<>
			<div className="grid gap-4 lg:grid-cols-2">
				<TrendPanel
					title="Hvor mange har meldt seg på noe?"
					kind="bar"
					data={distinct}
					max={calculateCeiling(
						Math.max(
							1,
							...(distinct.series[0]?.values ?? []).map((value) => value ?? 0),
							lastYear?.students ?? 0,
						) * 1.1,
						100,
					)}
					format={formatCount}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
					{...seasonFilter}
				/>
				<TrendPanel
					title="Hvor mange er med for første gang?"
					kind="bar"
					stacked
					data={arrivals}
					max={calculateCeiling(
						Math.max(
							1,
							...columns.map((column) => participationByCode.get(column.code)?.students ?? 0),
							lastYear?.students ?? 0,
						) * 1.1,
						100,
					)}
					format={formatCount}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
				<TrendPanel
					title="Hvor mange melder seg på flere arrangementer?"
					data={repeat}
					min={0}
					max={calculatePercentCeiling(repeat.series[0]?.values ?? [])}
					format={formatWholePercent}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
				<TrendPanel
					title="Hvor mange prikker har vi gitt?"
					kind="bar"
					data={prikkTrend}
					max={calculateCeiling(
						Math.max(1, ...(prikkTrend.series[0]?.values ?? []).map((value) => value ?? 0)) * 1.1,
						10,
					)}
					format={formatCount}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
				/>
				<TrendPanel
					title="Hvor stor del av de påmeldte fikk prikk?"
					data={prikkShare}
					min={0}
					max={calculatePercentCeiling(prikkShare.series[0]?.values ?? [])}
					format={formatWholePercent}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
				/>
				<TrendPanel
					title="Kunne studentene tenkt seg å jobbe i bedriften?"
					data={workInterest}
					min={0}
					max={100}
					format={formatWholePercent}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
			</div>
			<ProgramReachPanel
				reach={data.reach}
				cohort={kull}
				semester={formatInsightSemester(open).toLowerCase()}
				controls={kullSelect}
			/>
			<AdmissionTrend admissions={data.admissions} columns={columns} />
			<Breakdowns
				items={items}
				by={params.get("by")}
				onSelectionChange={(by) => params.update({ by })}
			/>
		</>
	);
}
