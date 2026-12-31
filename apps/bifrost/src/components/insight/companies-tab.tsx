"use client";

import type { api } from "@workspace/backend/convex/api";
import {
	type CompanyStats,
	calculateAverageRating,
	calculateLastYearValue,
	calculateRatio,
	calculateReturnRates,
	calculateSemesterValues,
	collectCompanyStats,
	collectOutboundTargets,
	filterScopeEvents,
	formatCompanyStatus,
	formatInsightSemester,
	formatRating,
	formatShare,
	getAttendance,
	getCompanyKind,
	getDemand,
	getNextSemester,
	getSemesterCodeByTime,
	type InsightEvent,
} from "@workspace/shared/insight";
import { formatCount, formatNokFromOre } from "@workspace/shared/products";
import { formatSemesterCode } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { Table } from "@workspace/ui/components/table";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { Fragment } from "react";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	MUTED_SERIES_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { ArchiveNote } from "./archive-note";
import {
	appendListingCount,
	CompanyMap,
	CompanyTenure,
	isListingCountUnknown,
	OutboundTargets,
	Revenue,
	RevenueByCompany,
} from "./company-portfolio";
import { CompanyOffers, FirstProductReturns, TopCompanies } from "./company-purchases";
import { FilterSelect } from "./filter-select";
import { calculateCeiling, formatWholePercent } from "./format";
import { buildTrendColumns, getScopeCode, useInsight } from "./insight-context";
import { InsightPanel, type Legend } from "./insight-panel";
import { useSeasonFilter } from "./season-filter";
import { TipMuted, useTip } from "./tooltip";
import { getTrackedIndex, TrendPanel, TrendSvg } from "./trend-chart";

const SORT_KEYS = [
	"revenue",
	"demand",
	"events",
	"attendance",
	"listings",
	"satisfaction",
	"work",
	"last",
	"reach",
] as const;
type SortKey = (typeof SORT_KEYS)[number];
const DEFAULT_SORT: SortKey = "revenue";

function parseSort(value: string | null, hasProgram: boolean): SortKey {
	const matchedKey = SORT_KEYS.find((key) => key === value) ?? DEFAULT_SORT;
	return matchedKey === "reach" && !hasProgram ? DEFAULT_SORT : matchedKey;
}

const STATUS_FILTERS = ["uten", "bekreftet"] as const;

function SortHeader({
	label,
	isActive,
	isAscending,
	onSort,
	isRightAligned = false,
}: Readonly<{
	label: string;
	isActive: boolean;
	isAscending: boolean;
	onSort: () => void;
	isRightAligned?: boolean;
}>) {
	const direction = isAscending ? "ascending" : "descending";
	const arrow = isAscending ? " ↑" : " ↓";
	return (
		<th
			className={`border-b px-3 py-2 font-normal whitespace-nowrap ${isRightAligned ? "text-right" : ""}`}
			aria-sort={isActive ? direction : "none"}
		>
			<Button
				type="button"
				variant={null}
				size="inline"
				className={`hover:text-foreground ${isActive ? "text-foreground" : "font-normal"}`}
				onClick={onSort}
			>
				{label}
				{isActive && arrow}
			</Button>
		</th>
	);
}

type CompaniesData = FunctionReturnType<typeof api.engagement.insight.companies>;
type CompanyRow = CompanyStats<CompaniesData["companies"][number]>;

const SPARK_WIDTH = 110;
const SPARK_HEIGHT = 34;
const SPARK_PAD = 6;
const SPARK_MIN_TOP = 150;
const SPARK_TOP_STEP = 50;

function calculateSparklineCeiling(allValues: readonly (number | null)[]) {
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
									: formatWholePercent(values[index] as number)}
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
			{last !== undefined && <span className="w-10 text-right">{formatWholePercent(last)}</span>}
		</span>
	);
}

function buildDemandSeries(
	events: readonly InsightEvent[],
	semesters: ReturnType<typeof useInsight>["semesters"],
) {
	return calculateSemesterValues(
		events,
		semesters,
		(semesterEvents) => getDemand(semesterEvents).demand,
	).map((point) => (point.value === null ? null : point.value * 100));
}

function WorkInterest({ yes, answers }: Readonly<{ yes: number; answers: number }>) {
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
	const average = calculateAverageRating(ratings);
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

function Attendance({ stats }: Readonly<{ stats: CompanyRow }>) {
	const tip = useTip();
	if (stats.attendance === null) return <span className="text-muted-foreground">Ikke målt</span>;
	const measured = getAttendance(stats.companyEvents);
	return (
		<span
			className="outline-none"
			{...tip(
				<div>
					<b className="font-semibold">{formatShare(stats.attendance)} møtte opp</b>
					<div>
						<TipMuted>
							{formatCount(measured.seats)} plasser på {formatCount(measured.eligible)}{" "}
							arrangementer
						</TipMuted>
					</div>
				</div>,
			)}
		>
			{formatShare(stats.attendance)}
		</span>
	);
}

export function CompaniesTab({
	events,
	data,
}: Readonly<{ events: readonly InsightEvent[]; data: CompaniesData }>) {
	const { now, semesters, scope, season, isRunning, open, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const columns = buildTrendColumns(semesters, isRunning);
	const codes = columns.map((column) => column.code);
	const selectedCode = getScopeCode(scope);

	const countCompanyKinds = (periodEvents: InsightEvent[]) => {
		const kinds = new Map<string, number>();
		for (const event of periodEvents) {
			if (!kinds.has(event.companyId)) kinds.set(event.companyId, getCompanyKind(event));
		}
		const returning = [...kinds.values()].filter((kind) => kind === 0).length;
		return { returning, fresh: kinds.size - returning, events: periodEvents.length };
	};
	const points = calculateSemesterValues(events, semesters, countCompanyKinds);
	const listKindCounts = (pick: (value: ReturnType<typeof countCompanyKinds>) => number) =>
		points.map(({ open: isOpen, value }) => (value.events === 0 && !isOpen ? null : pick(value)));
	const lastYear = calculateLastYearValue(events, now, countCompanyKinds);
	const trend = {
		columns,
		series: [
			{
				key: "returning",
				name: "Har hatt arrangement før",
				color: PRIMARY_SERIES_COLOR,
				values: listKindCounts(({ returning }) => returning),
			},
			{
				key: "fresh",
				name: "Første arrangement",
				color: INSIGHT_ACCENT_COLOR,
				values: listKindCounts(({ fresh }) => fresh),
			},
		],
		basisLabels: points.map(({ value }) =>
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

	const unfinishedSemester = isRunning ? open : getNextSemester(open);
	const comebacks = semesters.map((semester) =>
		calculateReturnRates(events, semester, unfinishedSemester),
	);
	const comebackTrend = {
		columns,
		series: [
			{
				key: "next",
				name: "Neste semester",
				color: PRIMARY_SERIES_COLOR,
				values: comebacks.map((entry) =>
					entry === null ? null : (calculateRatio(entry.returned, entry.companies) ?? 0) * 100,
				),
			},
			{
				key: "year",
				name: "Neste to semestre",
				color: INSIGHT_ACCENT_COLOR,
				values: comebacks.map((entry) =>
					entry?.returnedWithinYear == null
						? null
						: (calculateRatio(entry.returnedWithinYear, entry.companies) ?? 0) * 100,
				),
			},
		],
		basisLabels: comebacks.map((entry) => {
			if (entry === null) return null;
			const withinYear =
				entry.returnedWithinYear === null
					? ""
					: `, ${entry.returnedWithinYear} i løpet av de neste to semestrene`;
			return `${entry.returned} av ${entry.companies} bedrifter neste semester${withinYear}`;
		}),
	};
	const planByCode = new Map(data.plan.map((entry) => [entry.code, entry]));
	const planColumns = [
		...columns,
		...(planByCode.has(formatSemesterCode(data.target))
			? [
					{
						code: formatSemesterCode(data.target),
						name: formatInsightSemester(data.target),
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
		basisLabels: planColumns.map((column) => {
			const entry = planByCode.get(column.code);
			return entry ? `${entry.applications} søknader, ${entry.dates} ledige datoer` : null;
		}),
	};
	const planMax = calculateCeiling(
		Math.max(1, ...data.plan.flatMap((entry) => [entry.applications, entry.dates])) * 1.15,
		10,
	);

	const stats = collectCompanyStats(data.companies, events, selectedCode);
	const targets = collectOutboundTargets(
		collectCompanyStats(data.companies, events, null),
		semesters,
	);
	const averageDemand = getDemand(filterScopeEvents(events, scope)).demand;
	const program = params.get("program");
	const population = data.programs.find((entry) => entry.program === program)?.population ?? 0;
	const statusFilter = STATUS_FILTERS.find((value) => value === params.get("status")) ?? null;
	const expandedCompanyId = params.get("company");
	const sort = parseSort(params.get("sort"), program !== null);
	const isAscending = params.get("dir") === "asc";
	const updateSort = (key: SortKey) => {
		const isFlippingDirection = key === sort && !isAscending;
		params.update({
			sort: !isFlippingDirection && key === DEFAULT_SORT ? null : key,
			dir: isFlippingDirection ? "asc" : null,
		});
	};
	const targetSemesterName = formatInsightSemester(data.target).toLowerCase();

	const rows = stats
		.filter(
			(entry) =>
				statusFilter === null ||
				(statusFilter === "bekreftet") === (entry.company.status === "confirmed"),
		)
		.map((entry) => ({
			stats: entry,
			series: buildDemandSeries(
				events.filter((event) => event.companyId === entry.company.companyId),
				semesters,
			),
			reach:
				program && entry.company.reach.length > 0
					? (entry.company.reach.find(([name]) => name === program)?.[1] ?? 0)
					: null,
		}));
	const getSortValue = (row: (typeof rows)[number]): number => {
		const { stats: entry } = row;
		if (sort === "events") return entry.events;
		if (sort === "demand") return entry.demand ?? -1;
		if (sort === "attendance") return entry.attendance ?? -1;
		if (sort === "listings") return entry.listings;
		if (sort === "satisfaction") return calculateAverageRating(entry.ratings) ?? -1;
		if (sort === "work") return calculateRatio(entry.yes, entry.answers) ?? -1;
		if (sort === "last") return entry.lastEvent ?? 0;
		if (sort === "reach") return calculateRatio(row.reach ?? -1, population) ?? -1;
		return entry.revenueOre;
	};
	rows.sort((a, b) => (getSortValue(b) - getSortValue(a)) * (isAscending ? -1 : 1));
	const sparkStart = getTrackedIndex(codes);
	const sparkMax = calculateSparklineCeiling(rows.flatMap((row) => row.series));
	const tableLegend: Legend[] = [
		{ name: "Etterspørsel per semester", color: PRIMARY_SERIES_COLOR, mark: "line" },
		{ name: "100 %", color: MUTED_SERIES_COLOR, mark: "dashed" },
	];
	const columnCount = program ? 12 : 11;
	const toggleCompany = (companyId: string) =>
		params.update({
			company: expandedCompanyId === companyId ? null : companyId,
			...(rows.some((row) => row.stats.company.companyId === companyId) ? {} : { status: null }),
		});

	const renderCompanyDetail = (entry: CompanyRow, series: readonly (number | null)[]) => {
		const companyEvents = events.filter((event) => event.companyId === entry.company.companyId);
		const latestEvent = companyEvents.at(-1);
		const productName = latestEvent?.isArchived ? null : (latestEvent?.product ?? null);
		const peers = events.filter(
			(event) =>
				event.companyId !== entry.company.companyId &&
				(event.isArchived ? null : event.product) === productName,
		);
		const peerSeries = buildDemandSeries(peers, semesters);
		const plottedValues = [...series, ...peerSeries].filter(
			(value): value is number => value !== null,
		);
		const salesByCode = new Map(entry.company.sales.map((sale) => [sale.code, sale]));
		return (
			<tr>
				<td colSpan={columnCount} className="bg-muted/60 pt-1.5 pb-2">
					<div className="flex items-center gap-4 px-4 text-caption text-muted-foreground">
						<span className="inline-flex items-center gap-1.5">
							<i
								className="inline-block w-3.5 border-t-2"
								style={{ borderColor: PRIMARY_SERIES_COLOR }}
							/>
							{entry.company.name}
						</span>
						<span className="inline-flex items-center gap-1.5">
							<i className="inline-block w-3.5 border-t-2 border-muted-foreground" />
							Andre {productName?.toLowerCase() ?? "arrangementer"}
						</span>
						<Link
							className="ml-auto text-primary hover:underline"
							href={`/companies/${entry.company.companyId}`}
						>
							Åpne bedriften
						</Link>
					</div>
					<TrendSvg
						data={{
							columns,
							series: [
								{
									key: "own",
									name: entry.company.name,
									color: PRIMARY_SERIES_COLOR,
									values: series,
								},
								{
									key: "peers",
									name: `Andre ${productName?.toLowerCase() ?? "arrangementer"}`,
									color: "var(--muted-foreground)",
									values: peerSeries,
								},
							],
							basisLabels: codes.map((code) => {
								const sale = salesByCode.get(code);
								if (!sale) return null;
								return sale.archivedListings && sale.ore === 0
									? `${formatCount(sale.listings)} annonser`
									: appendListingCount(formatNokFromOre(sale.ore), {
											companyEvents: companyEvents.filter(
												({ start }) => getSemesterCodeByTime(start) === code,
											),
											listings: sale.listings,
										});
							}),
						}}
						min={Math.min(60, Math.floor(Math.min(...plottedValues) / 10) * 10)}
						max={calculateCeiling(Math.max(140, ...plottedValues), 10)}
						format={formatWholePercent}
						season="all"
						height={180}
					/>
				</td>
			</tr>
		);
	};

	const renderCompanyRow = ({ stats: entry, series, reach }: (typeof rows)[number]) => (
		<Fragment key={entry.company.companyId}>
			<tr
				className="border-b hover:bg-muted/60 data-[open=true]:bg-muted/60"
				data-open={expandedCompanyId === entry.company.companyId}
			>
				<td className="min-w-36 px-4 py-2">
					<Button
						type="button"
						variant="link"
						size="inline"
						className="text-left font-medium"
						aria-expanded={expandedCompanyId === entry.company.companyId}
						onClick={() => toggleCompany(entry.company.companyId)}
					>
						{entry.company.name}
					</Button>
					<div className="text-caption text-muted-foreground md:hidden">
						{formatCompanyStatus(entry.company)}
					</div>
				</td>
				<td className="px-3 py-2 max-md:hidden">{formatCompanyStatus(entry.company)}</td>
				<td className="px-3 py-2 whitespace-nowrap">
					<Sparkline
						name={entry.company.name}
						codes={codes.slice(sparkStart)}
						values={series.slice(sparkStart)}
						top={sparkMax}
					/>
				</td>
				{program && (
					<td className="px-3 py-2 text-right whitespace-nowrap max-md:hidden">
						<Reach n={reach} population={population} program={program} />
					</td>
				)}
				<td className="px-3 py-2 text-right whitespace-nowrap max-md:hidden">
					{formatCount(entry.events)}
				</td>
				<td className="px-3 py-2 text-right whitespace-nowrap max-md:hidden">
					<Attendance stats={entry} />
				</td>
				<td className="px-3 py-2 text-right whitespace-nowrap max-md:hidden">
					<Revenue stats={entry} />
				</td>
				<td className="px-3 py-2 text-right whitespace-nowrap max-md:hidden">
					{isListingCountUnknown(entry) ? (
						<span className="text-muted-foreground">Ikke målt</span>
					) : (
						formatCount(entry.listings)
					)}
				</td>
				<td className="px-3 py-2 text-right whitespace-nowrap max-md:hidden">
					<Satisfaction ratings={entry.ratings} />
				</td>
				<td className="px-3 py-2 text-right whitespace-nowrap max-md:hidden">
					<WorkInterest yes={entry.yes} answers={entry.answers} />
				</td>
				<td className="px-4 py-2 whitespace-nowrap text-muted-foreground max-md:hidden">
					{(entry.lastEvent === null ? null : getSemesterCodeByTime(entry.lastEvent)) ?? "Ingen"}
				</td>
			</tr>
			{expandedCompanyId === entry.company.companyId && renderCompanyDetail(entry, series)}
		</Fragment>
	);

	const renderSortHeader = (key: SortKey, label: string, isRightAligned = true) => (
		<SortHeader
			label={label}
			isRightAligned={isRightAligned}
			isActive={sort === key}
			isAscending={isAscending}
			onSort={() => updateSort(key)}
		/>
	);

	return (
		<>
			<ArchiveNote
				hasListings={data.companies.some(({ sales }) =>
					sales.some(({ archivedListings }) => archivedListings),
				)}
				hasPrices={events.some(({ isArchived, product }) => isArchived && product)}
			/>
			<OutboundTargets targets={targets} targetSemesterName={targetSemesterName} />
			<TrendPanel
				title="Bedrifter med arrangement per semester"
				kind="bar"
				isStacked
				data={trend}
				max={calculateCeiling(
					Math.max(
						1,
						...points.map(({ value }) => value.returning + value.fresh),
						trend.lastYear?.value ?? 0,
					) * 1.2,
					4,
				)}
				format={(value) => `${Math.round(value)}`}
				selectedCode={selectedCode}
				season={season}
				height={200}
				legend={[
					{ name: "Har hatt arrangement før", color: PRIMARY_SERIES_COLOR },
					{ name: "Første arrangement", color: INSIGHT_ACCENT_COLOR },
				]}
				lastYearLabel="Samme dato i fjor"
				{...seasonFilter}
			/>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<TrendPanel
					title="Bedrifter som kom tilbake"
					data={comebackTrend}
					min={0}
					max={100}
					format={formatWholePercent}
					selectedCode={selectedCode}
					season={season}
					isHalfWidth
					legend={[
						{ name: "Neste semester", color: PRIMARY_SERIES_COLOR, mark: "line" },
						{ name: "Neste to semestre", color: INSIGHT_ACCENT_COLOR, mark: "line" },
					]}
				/>
				<TrendPanel
					title="Søknader og ledige datoer per semester"
					kind="bar"
					data={planTrend}
					max={planMax}
					format={formatCount}
					selectedCode={selectedCode}
					season={season}
					isHalfWidth
				/>
			</div>
			<CompanyOffers plan={data.plan} columns={planColumns} />
			<CompanyMap
				stats={stats}
				averageDemand={averageDemand}
				toHref={(companyId) => params.buildHref({ company: companyId })}
				onPick={toggleCompany}
			/>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<RevenueByCompany stats={stats} />
				<CompanyTenure stats={stats} />
				<TopCompanies companies={data.companies} columns={columns} />
				<FirstProductReturns companies={data.companies} />
			</div>
			{stats.length > 0 && (
				<InsightPanel
					title="Bedrifter"
					alwaysShowControls={program !== null || statusFilter !== null}
					legend={tableLegend}
					controls={
						<>
							<FilterSelect
								label="Status"
								value={statusFilter}
								options={[
									{ value: null, label: "Alle bedrifter" },
									{ value: "uten", label: `Uten bekreftet ${targetSemesterName}` },
									{ value: "bekreftet", label: `Bekreftet ${targetSemesterName}` },
								]}
								onChange={(value) => params.update({ status: value })}
							/>
							<FilterSelect
								label="Studieprogram"
								value={program}
								options={[
									{ value: null, label: "Alle studieprogram" },
									...data.programs.map((entry) => ({
										value: entry.program,
										label: entry.program,
									})),
								]}
								onChange={(value) => params.update({ program: value })}
							/>
						</>
					}
				>
					<Table className="border-collapse tabular-nums">
						<thead className="text-left text-caption text-muted-foreground max-md:hidden">
							<tr>
								<th className="border-b px-4 py-2 font-normal">Bedrift</th>
								<th className="border-b px-3 py-2 font-normal">
									Status {formatSemesterCode(data.target)}
								</th>
								{renderSortHeader("demand", "Etterspørsel", false)}
								{program && renderSortHeader("reach", `Nådd på ${program}`)}
								{renderSortHeader("events", "Arrangementer")}
								{renderSortHeader("attendance", "Oppmøte")}
								{renderSortHeader("revenue", "Inntekt")}
								{renderSortHeader("listings", "Annonser")}
								{renderSortHeader("satisfaction", "Fornøydhet")}
								{renderSortHeader("work", "Vil jobbe der")}
								{renderSortHeader("last", "Sist", false)}
							</tr>
						</thead>
						<tbody>
							{rows.map(renderCompanyRow)}
							{rows.length === 0 && (
								<tr>
									<td colSpan={columnCount} className="px-4 py-3 text-muted-foreground">
										Ingen bedrifter med denne statusen
									</td>
								</tr>
							)}
						</tbody>
					</Table>
				</InsightPanel>
			)}
		</>
	);
}
