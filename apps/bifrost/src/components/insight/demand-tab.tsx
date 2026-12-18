"use client";

import {
	COMPANY_KIND_LABELS,
	companyKind,
	demandByEventBucket,
	eventsInScope,
	fillTimeBars,
	filterProduct,
	foodBuckets,
	getCapacity,
	getDemand,
	getFillTime,
	type InsightEvent,
	lastYearValue,
	listOffers,
	OFFER_LABELS,
	productBuckets,
	SIZE_LABELS,
	semesterCode,
	semesterStarts,
	sizeBucket,
	valuesPerSemester,
	WEEK_LABELS,
	weekBucket,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { HOUR_MS } from "@workspace/shared/time";
import { formatDistanceStrict } from "date-fns";
import { nb } from "date-fns/locale";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { type Breakdown, Breakdowns, barBreakdown, RowShell, Rows, Track } from "./bars";
import { FilterSelect } from "./filter-select";
import { axisRange, niceCeiling, percentValues } from "./format";
import { trendColumns, useInsight } from "./insight-context";
import { DataTable } from "./insight-panel";
import { useSeasonFilter } from "./season-filter";
import { TipSwatch } from "./tooltip";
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
								{formatCount(row.queue)} på venteliste eller med ubesvart tilbud
							</div>
						</div>
					}
				>
					<div className="grid gap-[3px]">
						<Track width={row.unused / biggest} height={8} color={INSIGHT_LIGHT_COLOR} />
						<Track width={row.queue / biggest} height={8} color={INSIGHT_ACCENT_COLOR} />
					</div>
				</RowShell>
			))}
		</Rows>
	);
}

export function DemandTab({ events }: Readonly<{ events: readonly InsightEvent[] }>) {
	const { now, semesters, scope, season, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const product = params.get("foodProduct");
	const capBy = params.get("capBy") === "uke" ? "uke" : "produkt";

	const points = valuesPerSemester(events, semesters, getDemand);
	const lastYear = lastYearValue(events, now, getDemand);
	const columns = trendColumns(semesters);
	const demand = points.map((point) => point.value.demand);
	const fill = points.map((point) => point.value.fill);
	const percents = percentValues([...demand, ...fill]);
	const range = axisRange(percents, {
		floor: 0,
		ceiling: Math.max(300, ...percents.map((value) => value ?? 0)),
	});
	const bases = points.map(({ value }) =>
		value.events === 0 ? null : `${value.events} arrangementer`,
	);

	const capacity = valuesPerSemester(events, semesters, getCapacity);
	const capacityMax = niceCeiling(
		Math.max(1, ...capacity.flatMap(({ value }) => [value.unused, value.queue])),
		100,
	);

	const fillTimes = valuesPerSemester(events, semesters, getFillTime);
	const lastYearFill = lastYearValue(events, now, getFillTime);
	const fillMax = niceCeiling(
		Math.max(
			1,
			...fillTimes.map(({ value }) => value.median ?? 0),
			lastYearFill?.value.median ?? 0,
		) * 1.15,
		48,
	);
	const offers = valuesPerSemester(events, semesters, listOffers);
	const lastYearOffers = lastYearValue(events, now, listOffers);
	const offerTotal = (value: ReturnType<typeof listOffers>) =>
		value.accepted + value.expired + value.declined;
	const offerValues = (pick: (value: ReturnType<typeof listOffers>) => number) =>
		offers.map(({ value }) => (value.events === 0 ? null : pick(value)));
	const offersMax = niceCeiling(
		Math.max(
			1,
			...offers.map(({ value }) => offerTotal(value)),
			lastYearOffers ? offerTotal(lastYearOffers.value) : 0,
		) * 1.2,
		10,
	);

	const scoped = eventsInScope(events, scope);
	const starts = semesterStarts(events);
	const rowMax = 1.4;
	const common = { average: 1, max: rowMax, what: "etterspørsel", valueLabel: "Etterspørsel" };
	const products = productBuckets(scoped);
	const foodEvents = filterProduct(scoped, product);
	const foods = foodBuckets(foodEvents);

	const capacityBy =
		capBy === "uke"
			? buildCapacityRows(scoped, WEEK_LABELS, (event) => weekBucket(event, starts))
			: buildCapacityRows(scoped, products.labels, products.bucketIndex);

	const fillBars = fillTimeBars(scoped, products.labels, products.bucketIndex);
	const fillMedian = getFillTime(scoped).median;

	const items: (Breakdown | null)[] = [
		barBreakdown("tidTilFullt", "Tid til fullt per produkt", fillBars, {
			average: fillMedian,
			averageName: "Median",
			max: Math.max(1, ...fillBars.map((row) => row.value ?? 0)) * 1.15,
			what: "til fullt",
			format: (hours) => formatDistanceStrict(0, hours * HOUR_MS, { locale: nb }),
			valueLabel: "Median",
		}),
		barBreakdown(
			"storrelse",
			"Størrelse",
			demandByEventBucket(scoped, SIZE_LABELS, (event) => sizeBucket(event.limit)),
			common,
		),
		barBreakdown(
			"uke",
			"Uke i semesteret",
			demandByEventBucket(scoped, WEEK_LABELS, (event) => weekBucket(event, starts)),
			common,
		),
		barBreakdown(
			"produkt",
			"Produkt",
			demandByEventBucket(scoped, products.labels, products.bucketIndex),
			common,
		),
		barBreakdown(
			"bedriften",
			"Bedriften",
			demandByEventBucket(scoped, COMPANY_KIND_LABELS, companyKind),
			common,
		),
		barBreakdown("mat", "Mat", demandByEventBucket(foodEvents, foods.labels, foods.bucketIndex), {
			...common,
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
		}),
		capacityBy.length === 0
			? null
			: {
					key: "kapasitet",
					title:
						capBy === "uke"
							? "Ledige plasser og venteliste per uke"
							: "Ledige plasser og venteliste per produkt",
					body: <CapacityRows rows={capacityBy} />,
					table: (
						<DataTable
							head={[
								{ label: capBy === "uke" ? "Uke" : "Produkt" },
								{ label: "Ledige plasser", right: true },
								{ label: "Venteliste", right: true },
							]}
							rows={capacityBy.map((row) => [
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
							value={capBy}
							options={[
								{ value: "produkt", label: "Etter produkt" },
								{ value: "uke", label: "Etter uke" },
							]}
							onChange={(value) => params.update({ capBy: value === "uke" ? "uke" : null })}
						/>
					),
					alwaysShowControls: capBy === "uke",
				},
	];

	return (
		<>
			<TrendPanel
				title="Etterspørsel og fylte plasser per semester"
				data={{
					columns,
					series: [
						{
							key: "demand",
							name: "Etterspørsel",
							color: PRIMARY_SERIES_COLOR,
							values: percentValues(demand),
						},
						{
							key: "fill",
							name: "Fylte plasser",
							color: INSIGHT_ACCENT_COLOR,
							values: percentValues(fill),
						},
					],
					bases,
					lastYear:
						lastYear?.value.demand === null || lastYear === null
							? null
							: { value: lastYear.value.demand * 100, name: "Etterspørsel" },
				}}
				min={range.min}
				max={range.max}
				format={(value) => `${Math.round(value)} %`}
				selectedCode={scope === "all" ? null : semesterCode(scope)}
				season={season}
				legend={[
					{ name: "Etterspørsel", color: PRIMARY_SERIES_COLOR, mark: "line" },
					{ name: "Fylte plasser", color: INSIGHT_ACCENT_COLOR, mark: "line" },
				]}
				lastYearLabel="Etterspørsel samme dato i fjor"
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
				selectedCode={scope === "all" ? null : semesterCode(scope)}
				season={season}
				height={190}
				legend={[
					{ name: "Ledige plasser", color: INSIGHT_LIGHT_COLOR },
					{ name: "Venteliste og ubesvart tilbud om plass", color: INSIGHT_ACCENT_COLOR },
				]}
			/>
			<div className="grid gap-4 max-md:gap-3 md:grid-cols-2">
				<TrendPanel
					title="Tid til fullt per semester"
					data={{
						columns,
						series: [
							{
								key: "fillTime",
								name: "Median tid til fullt",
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
								: { value: lastYearFill.value.median, name: "Tid til fullt" },
					}}
					max={fillMax}
					format={(hours) => formatDistanceStrict(0, hours * HOUR_MS, { locale: nb })}
					tickFormat={(hours) => `${formatCount(hours / 24)} d`}
					selectedCode={scope === "all" ? null : semesterCode(scope)}
					season={season}
					half
					lastYearLabel="Samme dato i fjor"
				/>
				<TrendPanel
					title="Tilbud om plass fra venteliste per semester"
					kind="bar"
					stacked
					data={{
						columns,
						series: [
							{
								key: "accepted",
								name: OFFER_LABELS[0],
								color: PRIMARY_SERIES_COLOR,
								values: offerValues((value) => value.accepted),
							},
							{
								key: "expired",
								name: OFFER_LABELS[1],
								color: INSIGHT_NEUTRAL_COLOR,
								values: offerValues((value) => value.expired),
							},
							{
								key: "declined",
								name: OFFER_LABELS[2],
								color: INSIGHT_ACCENT_COLOR,
								values: offerValues((value) => value.declined),
							},
						],
						bases: offers.map(({ value }) =>
							value.events === 0 ? null : `${value.events} arrangementer`,
						),
						lastYear: lastYearOffers?.value.events
							? { value: offerTotal(lastYearOffers.value), name: "Tilbud om plass" }
							: null,
					}}
					max={offersMax}
					format={formatCount}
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
