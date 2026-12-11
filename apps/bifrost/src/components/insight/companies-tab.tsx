"use client";

import type { api } from "@workspace/backend/convex/api";
import {
	comebackOf,
	companyKindOf,
	demandOf,
	type InsightEvent,
	insightSemesterOf,
	lastYearValue,
	ratio,
	semesterCode,
	semesterName,
	semesterPoints,
} from "@workspace/shared/insight";
import { formatCount, formatNokFromOre } from "@workspace/shared/products";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { Fragment } from "react";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	MUTED_SERIES_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { FilterSelect } from "./filter-select";
import { formatRating, formatShare, niceCeiling } from "./format";
import { trendColumns, useInsight } from "./insight-context";
import { InsightPanel, type Legend } from "./insight-panel";
import { useSeasonActs } from "./season-acts";
import { TipMuted, useTip } from "./tooltip";
import { TrendPanel, TrendSvg } from "./trend-chart";

const SORT_KEYS = ["demand", "events", "revenue", "satisfaction", "work", "last", "reach"] as const;
type SortKey = (typeof SORT_KEYS)[number];

function parseSort(value: string | null, hasProgram: boolean): SortKey {
	const found = SORT_KEYS.find((key) => key === value) ?? "demand";
	return found === "reach" && !hasProgram ? "demand" : found;
}

function averageOf(ratings: readonly number[]) {
	const answers = ratings.reduce((total, count) => total + count, 0);
	if (answers === 0) return null;
	return ratings.reduce((total, count, index) => total + count * (index + 1), 0) / answers;
}

function SortHeader({
	label,
	active,
	ascending,
	onSort,
	right = false,
	hideOnPhone = false,
}: Readonly<{
	label: string;
	active: boolean;
	ascending: boolean;
	onSort: () => void;
	right?: boolean;
	hideOnPhone?: boolean;
}>) {
	return (
		<th
			className={`border-b px-4 py-2 font-normal ${right ? "text-right" : ""} ${hideOnPhone ? "max-md:hidden" : ""}`}
			aria-sort={active ? (ascending ? "ascending" : "descending") : "none"}
		>
			<button
				type="button"
				className={`hover:text-foreground ${active ? "text-foreground font-medium" : ""}`}
				onClick={onSort}
			>
				{label}
				{active ? (ascending ? " ↑" : " ↓") : ""}
			</button>
		</th>
	);
}

type CompaniesData = FunctionReturnType<typeof api.engagement.insight.companies>;
type Candidate = CompaniesData["candidates"][number];

const STATUS_LABELS: Record<Candidate["status"], string> = {
	none: "Ingen søknad",
	applied: "Søknad til behandling",
	offer: "Tilbud sendt",
	declined: "Takket nei",
};

const SPARK_WIDTH = 140;
const SPARK_HEIGHT = 34;
const SPARK_PAD = 6;
const SPARK_MIN_TOP = 150;
const SPARK_TOP_STEP = 50;

function sparkTop(allValues: readonly (number | null)[]) {
	const highest = Math.max(0, ...allValues.filter((value): value is number => value !== null));
	return Math.max(SPARK_MIN_TOP, Math.ceil(highest / SPARK_TOP_STEP) * SPARK_TOP_STEP);
}

function Sparkline({
	name,
	codes,
	values,
	top,
}: Readonly<{
	name: string;
	codes: readonly string[];
	values: readonly (number | null)[];
	top: number;
}>) {
	const tip = useTip();
	const present = values.filter((value): value is number => value !== null);
	const x = (index: number) =>
		SPARK_PAD + (index * (SPARK_WIDTH - 2 * SPARK_PAD)) / Math.max(1, values.length - 1);
	const y = (value: number) =>
		SPARK_HEIGHT - SPARK_PAD - (value / top) * (SPARK_HEIGHT - 2 * SPARK_PAD);
	const segments: number[][] = [];
	let current: number[] = [];
	values.forEach((value, index) => {
		if (value === null) {
			if (current.length) segments.push(current);
			current = [];
		} else current.push(index);
	});
	if (current.length) segments.push(current);
	const last = present.at(-1);
	return (
		<span className="inline-flex items-center gap-2 whitespace-nowrap tabular-nums">
			<svg
				viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`}
				width={SPARK_WIDTH}
				height={SPARK_HEIGHT}
				role="img"
				aria-label={`${name}, etterspørsel per semester`}
				className="outline-none max-md:w-20"
				{...tip(
					<div>
						<b className="font-semibold">{name}, etterspørsel</b>
						{codes.map((code, index) => (
							<div key={code}>
								{code}:{" "}
								{values[index] === null
									? "ingen arrangement"
									: `${Math.round(values[index] as number)} %`}
							</div>
						))}
					</div>,
				)}
			>
				<title>{name}</title>
				<line
					x1="0"
					x2={SPARK_WIDTH}
					y1={y(100)}
					y2={y(100)}
					stroke={MUTED_SERIES_COLOR}
					strokeDasharray="2 2"
				/>
				{segments.map((segment) => (
					<path
						key={segment[0]}
						d={segment
							.map((index, step) => `${step ? "L" : "M"}${x(index)},${y(values[index] as number)}`)
							.join("")}
						fill="none"
						stroke={PRIMARY_SERIES_COLOR}
						strokeWidth="1.8"
					/>
				))}
				{segments.flat().map((index) => (
					<circle
						key={index}
						cx={x(index)}
						cy={y(values[index] as number)}
						r="2.5"
						fill={PRIMARY_SERIES_COLOR}
					/>
				))}
			</svg>
			{last !== undefined && <span className="w-10 text-right">{Math.round(last)} %</span>}
		</span>
	);
}

function demandSeries(
	events: readonly InsightEvent[],
	semesters: ReturnType<typeof useInsight>["semesters"],
) {
	return semesterPoints(events, semesters, (own) => demandOf(own).demand).map((point) =>
		point.value === null ? null : point.value * 100,
	);
}

function WantToWork({ yes, answers }: Readonly<{ yes: number; answers: number }>) {
	const tip = useTip();
	if (answers === 0) return <span className="text-muted-foreground">Ikke målt</span>;
	return (
		<span
			className="outline-none"
			{...tip(
				<div>
					<b className="font-semibold">{formatShare(yes / answers)} kunne tenkt seg å jobbe der</b>
					<div>
						<TipMuted>{answers} svar</TipMuted>
					</div>
				</div>,
			)}
		>
			{formatShare(yes / answers)}
		</span>
	);
}

function Satisfaction({ ratings }: Readonly<{ ratings: readonly number[] }>) {
	const tip = useTip();
	const average = averageOf(ratings);
	if (average === null) return <span className="text-muted-foreground">Ikke målt</span>;
	const answers = ratings.reduce((total, count) => total + count, 0);
	return (
		<span
			className="outline-none"
			{...tip(
				<div>
					<b className="font-semibold">{formatRating(average)} av 5</b>
					<div>
						<TipMuted>{answers} svar</TipMuted>
					</div>
				</div>,
			)}
		>
			{formatRating(average)}
		</span>
	);
}

function Reach({
	n,
	population,
	program,
}: Readonly<{ n: number | null; population: number; program: string }>) {
	const tip = useTip();
	if (n === null || population === 0)
		return <span className="text-muted-foreground">Ikke målt</span>;
	return (
		<span
			className="outline-none"
			{...tip(
				<div>
					{n} av {population} studenter på {program}
				</div>,
			)}
		>
			{formatShare(n / population)}
		</span>
	);
}

export function CompaniesTab({
	events,
	data,
}: Readonly<{ events: readonly InsightEvent[]; data: CompaniesData }>) {
	const { now, semesters, scope, season, open, params } = useInsight();
	const seasonActs = useSeasonActs();
	const columns = trendColumns(semesters);
	const codes = columns.map((column) => column.code);

	const companyCounts = (own: InsightEvent[]) => {
		const kinds = new Map<string, number>();
		for (const event of own) {
			if (!kinds.has(event.companyId)) kinds.set(event.companyId, companyKindOf(event));
		}
		const returning = [...kinds.values()].filter((kind) => kind === 0).length;
		return { returning, fresh: kinds.size - returning, events: own.length };
	};
	const points = semesterPoints(events, semesters, companyCounts);
	const lastYear = lastYearValue(events, now, companyCounts);
	const trend = {
		columns,
		series: [
			{
				key: "returning",
				name: "Har hatt arrangement før",
				color: PRIMARY_SERIES_COLOR,
				values: points.map(({ value }) => value.returning),
			},
			{
				key: "fresh",
				name: "Første arrangement",
				color: INSIGHT_ACCENT_COLOR,
				values: points.map(({ value }) => value.fresh),
			},
		],
		bases: points.map(({ value }) =>
			value.events === 0
				? null
				: `${value.returning + value.fresh} bedrifter, ${value.events} arrangementer`,
		),
		lastYear: lastYear
			? {
					value: lastYear.value.returning + lastYear.value.fresh,
					name: lastYear.semester.year.toString(),
				}
			: null,
	};

	const comebacks = semesters.map((semester) => comebackOf(events, semester, open));
	const comebackTrend = {
		columns,
		series: [
			{
				key: "comeback",
				name: "Kom tilbake neste semester",
				color: PRIMARY_SERIES_COLOR,
				values: comebacks.map((entry) =>
					entry === null ? null : (ratio(entry.returned, entry.companies) as number) * 100,
				),
			},
		],
		bases: comebacks.map((entry) =>
			entry === null ? null : `${entry.returned} av ${entry.companies} bedrifter`,
		),
	};
	const planByCode = new Map(data.plan.map((entry) => [entry.code, entry]));
	const planColumns = [
		...columns,
		...(planByCode.has(semesterCode(data.target))
			? [
					{
						code: semesterCode(data.target),
						name: semesterName(data.target),
						season: data.target.semester,
						open: false,
					},
				]
			: []),
	];
	const planTrend = {
		columns: planColumns,
		series: [
			{
				key: "applications",
				name: "Søknader",
				color: PRIMARY_SERIES_COLOR,
				values: planColumns.map((column) => planByCode.get(column.code)?.applications ?? null),
			},
			{
				key: "dates",
				name: "Ledige datoer",
				color: INSIGHT_LIGHT_COLOR,
				values: planColumns.map((column) => planByCode.get(column.code)?.dates ?? null),
			},
		],
		bases: planColumns.map((column) => {
			const entry = planByCode.get(column.code);
			return entry ? `${entry.applications} søknader, ${entry.dates} ledige datoer` : null;
		}),
	};
	const planMax = niceCeiling(
		Math.max(1, ...data.plan.flatMap((entry) => [entry.applications, entry.dates])) * 1.15,
		10,
	);
	const program = params.get("program");
	const population = data.programs.find((entry) => entry.program === program)?.population ?? 0;
	const expanded = params.get("company");
	const sort = parseSort(params.get("sort"), program !== null);
	const ascending = params.get("dir") === "asc";
	const sortBy = (key: SortKey) =>
		params.update({
			sort: key === sort && !ascending ? key : key === "demand" ? null : key,
			dir: key === sort && !ascending ? "asc" : null,
		});
	const openSemester = semesters.at(-1) ?? open;

	const rows = data.candidates.map((candidate) => ({
		candidate,
		series: demandSeries(
			events.filter((event) => event.companyId === candidate.companyId),
			semesters,
		),
		reach:
			program && candidate.reach.length > 0
				? (candidate.reach.find(([name]) => name === program)?.[1] ?? 0)
				: null,
	}));
	const latest = (series: readonly (number | null)[]) =>
		series.filter((value) => value !== null).at(-1) ?? -1;
	const sortKey = (row: (typeof rows)[number]): number => {
		const { candidate } = row;
		if (sort === "events") return candidate.events;
		if (sort === "revenue") return candidate.revenueOre;
		if (sort === "satisfaction") return averageOf(candidate.ratings) ?? -1;
		if (sort === "work") return ratio(candidate.wantToWork.yes, candidate.wantToWork.answers) ?? -1;
		if (sort === "last") return candidate.lastEvent;
		if (sort === "reach") return ratio(row.reach ?? -1, population) ?? -1;
		return latest(row.series);
	};
	rows.sort((a, b) => (sortKey(b) - sortKey(a)) * (ascending ? -1 : 1));
	const sparkMax = sparkTop(rows.flatMap((row) => row.series));
	const tableLegend: Legend[] = [
		{ name: "Etterspørsel per semester", color: PRIMARY_SERIES_COLOR, mark: "line" },
		{ name: "100 %", color: MUTED_SERIES_COLOR, mark: "dashed" },
	];
	const live = rows.filter(({ candidate }) => candidate.status !== "declined");
	const declined = rows.filter(({ candidate }) => candidate.status === "declined");

	const detail = (candidate: Candidate, series: readonly (number | null)[]) => {
		const own = events.filter((event) => event.companyId === candidate.companyId);
		const productName = own.at(-1)?.product ?? null;
		const peers = events.filter(
			(event) => event.companyId !== candidate.companyId && event.product === productName,
		);
		const peerSeries = demandSeries(peers, semesters);
		const shown = [...series, ...peerSeries].filter((value): value is number => value !== null);
		return (
			<tr>
				<td colSpan={9} className="bg-muted/60 pt-1.5 pb-2">
					<div className="text-muted-foreground flex items-center gap-4 px-4 text-[12.5px]">
						<span className="inline-flex items-center gap-1.5">
							<i
								className="inline-block w-3.5 border-t-2"
								style={{ borderColor: PRIMARY_SERIES_COLOR }}
							/>
							{candidate.name}
						</span>
						<span className="inline-flex items-center gap-1.5">
							<i className="border-muted-foreground inline-block w-3.5 border-t-2" />
							Andre {productName?.toLowerCase() ?? "arrangementer"}
						</span>
						<Link
							className="text-primary ml-auto hover:underline"
							href={`/companies/${candidate.companyId}`}
						>
							Åpne bedriften
						</Link>
					</div>
					<TrendSvg
						data={{
							columns,
							series: [
								{ key: "own", name: candidate.name, color: PRIMARY_SERIES_COLOR, values: series },
								{
									key: "peers",
									name: `Andre ${productName?.toLowerCase() ?? "arrangementer"}`,
									color: "var(--muted-foreground)",
									values: peerSeries,
								},
							],
						}}
						min={Math.min(60, Math.floor(Math.min(...shown) / 10) * 10)}
						max={niceCeiling(Math.max(140, ...shown), 10)}
						format={(value) => `${Math.round(value)} %`}
						season="all"
						height={180}
					/>
				</td>
			</tr>
		);
	};

	const row = ({ candidate, series, reach }: (typeof rows)[number]) => (
		<Fragment key={candidate.companyId}>
			<tr
				className="hover:bg-muted/60 data-[open=true]:bg-muted/60 border-b"
				data-open={expanded === candidate.companyId}
			>
				<td className="min-w-40 px-4 py-2">
					<button
						type="button"
						className="text-primary text-left font-medium hover:underline"
						aria-expanded={expanded === candidate.companyId}
						onClick={() =>
							params.update({
								company: expanded === candidate.companyId ? null : candidate.companyId,
							})
						}
					>
						{candidate.name}
					</button>
					<div className="text-muted-foreground text-[13px] md:hidden">
						{STATUS_LABELS[candidate.status]}
					</div>
				</td>
				<td className="px-4 py-2 max-md:hidden">{STATUS_LABELS[candidate.status]}</td>
				<td className="px-4 py-2 whitespace-nowrap">
					<Sparkline name={candidate.name} codes={codes} values={series} top={sparkMax} />
				</td>
				{program && (
					<td className="px-4 py-2 text-right max-md:hidden">
						<Reach n={reach} population={population} program={program} />
					</td>
				)}
				<td className="px-4 py-2 text-right max-md:hidden">{formatCount(candidate.events)}</td>
				<td className="px-4 py-2 text-right whitespace-nowrap max-md:hidden">
					{candidate.revenueOre === 0 ? (
						<span className="text-muted-foreground">Ikke målt</span>
					) : (
						formatNokFromOre(candidate.revenueOre)
					)}
				</td>
				<td className="px-4 py-2 text-right max-md:hidden">
					<Satisfaction ratings={candidate.ratings} />
				</td>
				<td className="px-4 py-2 text-right max-md:hidden">
					<WantToWork yes={candidate.wantToWork.yes} answers={candidate.wantToWork.answers} />
				</td>
				<td className="text-muted-foreground px-4 py-2 whitespace-nowrap max-md:hidden">
					{semesterName(insightSemesterOf(candidate.lastEvent) ?? openSemester)}
				</td>
			</tr>
			{expanded === candidate.companyId && detail(candidate, series)}
		</Fragment>
	);

	return (
		<>
			<TrendPanel
				title="Bedrifter med arrangement per semester"
				kind="bar"
				stacked
				data={trend}
				max={niceCeiling(
					Math.max(
						1,
						...points.map(({ value }) => value.returning + value.fresh),
						trend.lastYear?.value ?? 0,
					) * 1.2,
					4,
				)}
				format={(value) => `${Math.round(value)}`}
				selectedCode={scope === "all" ? null : semesterCode(scope)}
				season={season}
				height={200}
				legend={[
					{ name: "Har hatt arrangement før", color: PRIMARY_SERIES_COLOR },
					{ name: "Første arrangement", color: INSIGHT_ACCENT_COLOR },
				]}
				lastYearLabel="Samme dato i fjor"
				{...seasonActs}
			/>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<TrendPanel
					title="Kom tilbake neste semester"
					data={comebackTrend}
					min={0}
					max={100}
					format={(value) => `${Math.round(value)} %`}
					selectedCode={scope === "all" ? null : semesterCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
				<TrendPanel
					title="Søknader og ledige datoer per semester"
					kind="bar"
					data={planTrend}
					max={planMax}
					format={formatCount}
					selectedCode={scope === "all" ? null : semesterCode(scope)}
					season={season}
					half
				/>
			</div>
			{rows.length > 0 && (
				<InsightPanel
					title={`Uten bekreftet arrangement ${semesterName(data.target).toLowerCase()}`}
					keepActs={program !== null}
					legend={tableLegend}
					acts={
						<FilterSelect
							label="Studieprogram"
							value={program}
							options={[
								{ value: null, label: "Alle studieprogram" },
								...data.programs.map((entry) => ({ value: entry.program, label: entry.program })),
							]}
							onChange={(value) => params.update({ program: value })}
						/>
					}
				>
					<div className="overflow-x-auto">
						<table className="w-full border-collapse tabular-nums">
							<thead className="text-muted-foreground text-left text-[13px] max-md:hidden">
								<tr>
									<th className="border-b px-4 py-2 font-normal">Bedrift</th>
									<th className="border-b px-4 py-2 font-normal">Status</th>
									<SortHeader
										label="Etterspørsel"
										active={sort === "demand"}
										ascending={ascending}
										onSort={() => sortBy("demand")}
									/>
									{program && (
										<SortHeader
											label={`Nådd på ${program}`}
											right
											active={sort === "reach"}
											ascending={ascending}
											onSort={() => sortBy("reach")}
										/>
									)}
									<SortHeader
										label="Arrangementer totalt"
										right
										active={sort === "events"}
										ascending={ascending}
										onSort={() => sortBy("events")}
									/>
									<SortHeader
										label="Inntekt totalt"
										right
										active={sort === "revenue"}
										ascending={ascending}
										onSort={() => sortBy("revenue")}
									/>
									<SortHeader
										label="Fornøydhet"
										right
										active={sort === "satisfaction"}
										ascending={ascending}
										onSort={() => sortBy("satisfaction")}
									/>
									<SortHeader
										label="Kunne tenkt seg å jobbe der"
										right
										active={sort === "work"}
										ascending={ascending}
										onSort={() => sortBy("work")}
									/>
									<SortHeader
										label="Siste arrangement"
										active={sort === "last"}
										ascending={ascending}
										onSort={() => sortBy("last")}
									/>
								</tr>
							</thead>
							<tbody>
								{live.map(row)}
								{declined.length > 0 && (
									<>
										<tr>
											<td
												colSpan={9}
												className="bg-muted text-muted-foreground px-4 py-1.5 text-[12.5px]"
											>
												Takket nei
											</td>
										</tr>
										{declined.map(row)}
									</>
								)}
							</tbody>
						</table>
					</div>
				</InsightPanel>
			)}
		</>
	);
}
