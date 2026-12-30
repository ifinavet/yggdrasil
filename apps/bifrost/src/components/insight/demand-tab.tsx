"use client";

import {
	type BarRow,
	buildFillTimeBars,
	buildFoodBuckets,
	buildProductBuckets,
	COMPANY_KIND_LABELS,
	calculateBucketDemand,
	calculateLastYearValue,
	calculateSemesterValues,
	collectSemesterStarts,
	filterProduct,
	filterScopeEvents,
	getCapacity,
	getCompanyKind,
	getDemand,
	getFillTime,
	getSizeBucket,
	getWeekBucket,
	getWeekdayBucket,
	type InsightEvent,
	listOffers,
	OFFER_LABELS,
	SIZE_LABELS,
	WEEK_LABELS,
	WEEKDAY_LABELS,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { BarTrack } from "@workspace/ui/components/bar-track";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import {
	BarList,
	BarTable,
	type Breakdown,
	type BreakdownControls,
	Breakdowns,
	RowShell,
	Rows,
	selectRowsBreakdown,
} from "./bars";
import { buildDemandBreakdown, sortRowsByDemand } from "./demand-bars";
import { FilterSelect } from "./filter-select";
import {
	calculateAxisRange,
	calculateCeiling,
	convertToPercentValues,
	formatHours,
	formatPerTenSeats,
	formatShortDecimal,
} from "./format";
import { buildTrendColumns, getScopeCode, useInsight } from "./insight-context";
import { InsightTable } from "./insight-panel";
import { useSeasonFilter } from "./season-filter";
import { TipMuted, TipSwatch } from "./tooltip";
import { TrendPanel } from "./trend-chart";

type CapacityRow = { label: string; unused: number; queue: number };

function buildCapacityRows(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketIndex: (event: InsightEvent) => number | null,
): CapacityRow[] {
	return labels.flatMap((label, index) => {
		const group = events.filter((event) => bucketIndex(event) === index);
		if (group.length === 0) return [];
		const { unused, queue } = getCapacity(group);
		return [{ label, unused, queue }];
	});
}

function CapacityRows({ rows }: Readonly<{ rows: readonly CapacityRow[] }>) {
	const biggest = Math.max(1, ...rows.flatMap((row) => [row.unused, row.queue]));
	return (
		<Rows>
			{rows.map((row) => (
				<RowShell
					key={row.label}
					label={row.label}
					value={`${row.unused - row.queue > 0 ? "+" : ""}${formatCount(row.unused - row.queue)} plasser`}
					tip={
						<div>
							<b className="font-semibold">{row.label}</b>
							<div>
								<TipSwatch color={INSIGHT_LIGHT_COLOR} />
								{formatCount(row.unused)} ledige plasser
							</div>
							<div>
								<TipSwatch color={INSIGHT_ACCENT_COLOR} />
								{formatCount(row.queue)} på venteliste, også de som ikke har svart på tilbud
							</div>
						</div>
					}
				>
					<div className="grid gap-[3px]">
						<BarTrack width={row.unused / biggest} height={8} color={INSIGHT_LIGHT_COLOR} />
						<BarTrack width={row.queue / biggest} height={8} color={INSIGHT_ACCENT_COLOR} />
					</div>
				</RowShell>
			))}
		</Rows>
	);
}

const FILL_GROUPINGS = [
	{ value: "produkt", label: "Etter produkt", column: "Produkt" },
	{ value: "ukedag", label: "Etter ukedag", column: "Ukedag" },
	{ value: "uke", label: "Etter uke", column: "Uke i semesteret" },
] as const;

function buildFillTimeBreakdown(
	rows: readonly BarRow[],
	median: number | null,
	column: string,
	controls: BreakdownControls,
): Breakdown | null {
	const scale = Math.max(1, median ?? 0, ...rows.map((row) => row.value ?? 0)) * 1.05;
	return selectRowsBreakdown(rows, {
		key: "tidTilFullt",
		title: "Hvor fort blir det fullt?",
		body: (
			<BarList
				height={16}
				marker={median === null ? undefined : median / scale}
				rows={rows.map((row) => ({
					label: row.label,
					value: <span className="font-semibold">{formatHours(row.value ?? 0)}</span>,
					width: (row.value ?? 0) / scale,
					detail: (
						<>
							<div>Halvparten ble fulle innen {formatHours(row.value ?? 0)}</div>
							<TipMuted>{row.events} arrangementer</TipMuted>
						</>
					),
				}))}
			/>
		),
		table: (
			<BarTable
				title={column}
				rows={rows}
				format={formatHours}
				valueLabel="Halvparten ble fulle innen"
			/>
		),
		legend:
			median === null
				? []
				: [
						{
							name: "Av arrangementene som ble fulle, ble halvparten fulle raskere enn dette",
							mark: "average",
						},
					],
		...controls,
	});
}

export function DemandTab({ events }: Readonly<{ events: readonly InsightEvent[] }>) {
	const { now, semesters, scope, season, running, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const product = params.get("foodProduct");
	const fillGrouping =
		FILL_GROUPINGS.find(({ value }) => value === params.get("fillBy")) ?? FILL_GROUPINGS[0];
	const capacityGrouping = params.get("capBy") === "uke" ? "uke" : "produkt";

	const points = calculateSemesterValues(events, semesters, getDemand);
	const lastYear = calculateLastYearValue(events, now, getDemand);
	const columns = buildTrendColumns(semesters, running);
	const demand = points.map((point) => point.value.demand);
	const fill = points.map((point) => point.value.fill);
	const percents = convertToPercentValues([...demand, ...fill]);
	const range = calculateAxisRange(percents, {
		floor: 0,
		ceiling: Math.max(300, ...percents.map((value) => value ?? 0)),
	});
	const bases = points.map(({ value }) =>
		value.events === 0 ? null : `${value.events} arrangementer`,
	);

	const capacity = calculateSemesterValues(events, semesters, getCapacity);
	const capacityMax = calculateCeiling(
		Math.max(1, ...capacity.flatMap(({ value }) => [value.unused, value.queue])),
		100,
	);

	const fillTimes = calculateSemesterValues(events, semesters, getFillTime);
	const lastYearFill = calculateLastYearValue(events, now, getFillTime);
	const fillMax = calculateCeiling(
		Math.max(
			1,
			...fillTimes.map(({ value }) => value.median ?? 0),
			lastYearFill?.value.median ?? 0,
		) * 1.15,
		48,
	);
	const offers = calculateSemesterValues(events, semesters, listOffers);
	const lastYearOffers = calculateLastYearValue(events, now, listOffers);
	const sumOfferAnswers = (value: ReturnType<typeof listOffers>) =>
		value.accepted + value.expired + value.declined;
	const listOfferValues = (pick: (value: ReturnType<typeof listOffers>) => number) =>
		offers.map(({ value }) => (value.events === 0 ? null : pick(value)));
	const offersMax = calculateCeiling(
		Math.max(
			1,
			...offers.map(({ value }) => sumOfferAnswers(value)),
			lastYearOffers ? sumOfferAnswers(lastYearOffers.value) : 0,
		) * 1.2,
		10,
	);

	const scoped = filterScopeEvents(events, scope);
	const starts = collectSemesterStarts(events);
	const products = buildProductBuckets(scoped);
	const foodEvents = filterProduct(scoped, product);
	const foods = buildFoodBuckets(foodEvents);

	const capacityRows =
		capacityGrouping === "uke"
			? buildCapacityRows(scoped, WEEK_LABELS, (event) => getWeekBucket(event, starts))
			: buildCapacityRows(scoped, products.labels, products.bucketIndex);

	const fillBuckets = {
		produkt: products,
		ukedag: { labels: WEEKDAY_LABELS, bucketIndex: getWeekdayBucket },
		uke: {
			labels: WEEK_LABELS,
			bucketIndex: (event: InsightEvent) => getWeekBucket(event, starts),
		},
	}[fillGrouping.value];
	const fillBars = buildFillTimeBars(scoped, fillBuckets.labels, fillBuckets.bucketIndex);
	const fillMedian = getFillTime(scoped).median;

	const items: (Breakdown | null)[] = [
		buildFillTimeBreakdown(fillBars, fillMedian, fillGrouping.column, {
			controls: (
				<FilterSelect
					label="Fordel tiden til det blir fullt"
					value={fillGrouping.value}
					options={FILL_GROUPINGS}
					onChange={(value) => params.update({ fillBy: value === "produkt" ? null : value })}
				/>
			),
			alwaysShowControls: fillGrouping.value !== "produkt",
		}),
		buildDemandBreakdown(
			"storrelse",
			{ title: "Er store arrangementer vanskeligere å fylle?", column: "Størrelse" },
			calculateBucketDemand(scoped, SIZE_LABELS, (event) => getSizeBucket(event.limit)),
		),
		buildDemandBreakdown(
			"uke",
			{ title: "Når i semesteret vil flest være med?", column: "Uke i semesteret" },
			calculateBucketDemand(scoped, WEEK_LABELS, (event) => getWeekBucket(event, starts)),
		),
		buildDemandBreakdown(
			"ukedag",
			{ title: "Hvilken ukedag vil flest være med?", column: "Ukedag" },
			calculateBucketDemand(scoped, WEEKDAY_LABELS, getWeekdayBucket),
		),
		buildDemandBreakdown(
			"produkt",
			{ title: "Hvilke arrangementer vil flest på?", column: "Produkt" },
			sortRowsByDemand(calculateBucketDemand(scoped, products.labels, products.bucketIndex)),
		),
		buildDemandBreakdown(
			"bedriften",
			{ title: "Er nye bedrifter like populære?", column: "Bedriften" },
			calculateBucketDemand(scoped, COMPANY_KIND_LABELS, getCompanyKind),
		),
		buildDemandBreakdown(
			"mat",
			{ title: "Hvilken mat trekker flest?", column: "Mat" },
			sortRowsByDemand(calculateBucketDemand(foodEvents, foods.labels, foods.bucketIndex)),
			{
				controls: (
					<FilterSelect
						label="Produkt"
						value={product}
						options={[
							{ value: null, label: "Alle produkter" },
							...products.labels.map((label) => ({ value: label, label })),
						]}
						onChange={(value) => params.update({ foodProduct: value })}
					/>
				),
				alwaysShowControls: product !== null,
			},
		),
		capacityRows.length === 0
			? null
			: {
					key: "kapasitet",
					title:
						capacityGrouping === "uke"
							? "Ledige plasser og venteliste per uke"
							: "Ledige plasser og venteliste per produkt",
					body: <CapacityRows rows={capacityRows} />,
					table: (
						<InsightTable
							head={[
								{ label: capacityGrouping === "uke" ? "Uke" : "Produkt" },
								{ label: "Ledige plasser", right: true },
								{ label: "Venteliste", right: true },
							]}
							rows={capacityRows.map((row) => [
								row.label,
								formatCount(row.unused),
								formatCount(row.queue),
							])}
						/>
					),
					legend: [
						{ name: "Ledige plasser", color: INSIGHT_LIGHT_COLOR },
						{ name: "Venteliste", color: INSIGHT_ACCENT_COLOR },
					],
					controls: (
						<FilterSelect
							label="Fordel ledige plasser og venteliste"
							value={capacityGrouping}
							options={[
								{ value: "produkt", label: "Etter produkt" },
								{ value: "uke", label: "Etter uke" },
							]}
							onChange={(value) => params.update({ capBy: value === "uke" ? "uke" : null })}
						/>
					),
					alwaysShowControls: capacityGrouping === "uke",
				},
	];

	return (
		<>
			<TrendPanel
				title="Hvor mange ville være med per 10 plasser, og hvor mange fikk plass?"
				data={{
					columns,
					series: [
						{
							key: "demand",
							name: "Ville være med",
							color: PRIMARY_SERIES_COLOR,
							values: convertToPercentValues(demand),
						},
						{
							key: "fill",
							name: "Fikk plass",
							color: INSIGHT_ACCENT_COLOR,
							values: convertToPercentValues(fill),
						},
					],
					bases,
					lastYear:
						lastYear?.value.demand === null || lastYear === null
							? null
							: { value: lastYear.value.demand * 100, name: "Ville være med" },
				}}
				min={range.min}
				max={range.max}
				format={(value) => formatPerTenSeats(value / 100)}
				tickFormat={(value) => formatShortDecimal(value / 10)}
				selectedCode={getScopeCode(scope)}
				season={season}
				legend={[
					{ name: "Ville være med", color: PRIMARY_SERIES_COLOR, mark: "line" },
					{ name: "Fikk plass", color: INSIGHT_ACCENT_COLOR, mark: "line" },
				]}
				lastYearLabel="Ville være med, samme dato i fjor"
				{...seasonFilter}
			/>
			<TrendPanel
				title="Ledige plasser og venteliste per semester"
				kind="bar"
				data={{
					columns,
					series: [
						{
							key: "unused",
							name: "Ledige plasser",
							color: INSIGHT_LIGHT_COLOR,
							values: capacity.map(({ value }) => value.unused),
						},
						{
							key: "queue",
							name: "Venteliste",
							color: INSIGHT_ACCENT_COLOR,
							values: capacity.map(({ value }) => value.queue),
						},
					],
					bases,
				}}
				max={capacityMax}
				format={formatCount}
				selectedCode={getScopeCode(scope)}
				season={season}
				height={190}
				legend={[
					{ name: "Ledige plasser", color: INSIGHT_LIGHT_COLOR },
					{ name: "Venteliste, også de som ikke har svart på tilbud", color: INSIGHT_ACCENT_COLOR },
				]}
			/>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<TrendPanel
					title="Blir det fullt raskere enn før?"
					data={{
						columns,
						series: [
							{
								key: "fillTime",
								name: "Halvparten ble fulle innen",
								color: PRIMARY_SERIES_COLOR,
								values: fillTimes.map(({ value }) => value.median),
							},
						],
						bases: fillTimes.map(({ value }) =>
							value.events === 0
								? null
								: `${value.filled} av ${value.events} arrangementer ble fulle`,
						),
						lastYear:
							lastYearFill?.value.median == null
								? null
								: { value: lastYearFill.value.median, name: "Halvparten ble fulle innen" },
					}}
					max={fillMax}
					format={formatHours}
					tickFormat={(hours) => `${formatCount(hours / 24)} d`}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
				<TrendPanel
					title="Hva svarer de som får tilbud om plass fra ventelisten?"
					kind="bar"
					stacked
					data={{
						columns,
						series: [
							{
								key: "accepted",
								name: OFFER_LABELS[0],
								color: PRIMARY_SERIES_COLOR,
								values: listOfferValues((value) => value.accepted),
							},
							{
								key: "expired",
								name: OFFER_LABELS[1],
								color: INSIGHT_NEUTRAL_COLOR,
								values: listOfferValues((value) => value.expired),
							},
							{
								key: "declined",
								name: OFFER_LABELS[2],
								color: INSIGHT_ACCENT_COLOR,
								values: listOfferValues((value) => value.declined),
							},
						],
						bases: offers.map(({ value }) =>
							value.events === 0 ? null : `${value.events} arrangementer`,
						),
						lastYear: lastYearOffers?.value.events
							? { value: sumOfferAnswers(lastYearOffers.value), name: "Tilbud om plass" }
							: null,
					}}
					max={offersMax}
					format={formatCount}
					selectedCode={getScopeCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
			</div>
			<Breakdowns
				items={items}
				by={params.get("by")}
				onSelectionChange={(by) => params.update({ by })}
			/>
		</>
	);
}
