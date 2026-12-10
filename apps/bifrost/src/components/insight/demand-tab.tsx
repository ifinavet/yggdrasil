"use client";

import {
	COMPANY_KIND_LABELS,
	capacityOf,
	companyKindOf,
	demandByEventBucket,
	demandOf,
	eventsInScope,
	filterProduct,
	foodBuckets,
	type InsightEvent,
	lastYearValue,
	productBuckets,
	SIZE_LABELS,
	semesterCode,
	semesterPoints,
	semesterStartsOf,
	sizeBucketOf,
	WEEK_LABELS,
	weekBucketOf,
} from "@workspace/shared/insight";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { type Breakdown, Breakdowns, barBreakdown, RowShell, Rows, Track } from "./bars";
import { FilterSelect } from "./filter-select";
import { axisRange, formatNumber, niceCeiling, percentValues } from "./format";
import { trendColumns, useInsight } from "./insight-context";
import { DataTable } from "./insight-panel";
import { useSeasonActs } from "./season-acts";
import { TipSwatch } from "./tooltip";
import { TrendPanel } from "./trend-chart";

type CapacityRow = { label: string; unused: number; queue: number };

function capacityRows(
	events: readonly InsightEvent[],
	labels: readonly string[],
	bucketOf: (event: InsightEvent) => number | null,
): CapacityRow[] {
	return labels.flatMap((label, index) => {
		const group = events.filter((event) => bucketOf(event) === index);
		if (group.length === 0) return [];
		const { unused, queue } = capacityOf(group);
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
					value={`${row.unused - row.queue > 0 ? "+" : ""}${formatNumber(row.unused - row.queue)}`}
					tip={
						<div>
							<b className="font-semibold">{row.label}</b>
							<div>
								<TipSwatch color={INSIGHT_LIGHT_COLOR} />
								{formatNumber(row.unused)} ledige plasser
							</div>
							<div>
								<TipSwatch color={INSIGHT_ACCENT_COLOR} />
								{formatNumber(row.queue)} på venteliste eller med ubesvart tilbud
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
	const seasonActs = useSeasonActs();
	const product = params.get("foodProduct");
	const capBy = params.get("capBy") === "uke" ? "uke" : "produkt";

	const points = semesterPoints(events, semesters, demandOf);
	const lastYear = lastYearValue(events, now, demandOf);
	const columns = trendColumns(semesters);
	const demand = points.map((point) => point.value.demand);
	const fill = points.map((point) => point.value.fill);
	const range = axisRange(percentValues([...demand, ...fill]), { floor: 0, ceiling: 300 });
	const bases = points.map(({ value }) =>
		value.events === 0 ? null : `${value.events} arrangementer`,
	);

	const capacity = semesterPoints(events, semesters, capacityOf);
	const capacityMax = niceCeiling(
		Math.max(1, ...capacity.flatMap(({ value }) => [value.unused, value.queue])),
		100,
	);

	const scoped = eventsInScope(events, scope);
	const starts = semesterStartsOf(events);
	const rowMax = 1.4;
	const common = { average: 1, max: rowMax, what: "etterspørsel", valueLabel: "Etterspørsel" };
	const products = productBuckets(scoped);
	const foodEvents = filterProduct(scoped, product);
	const foods = foodBuckets(foodEvents);

	const capacityBy =
		capBy === "uke"
			? capacityRows(scoped, WEEK_LABELS, (event) => weekBucketOf(event, starts))
			: capacityRows(scoped, products.labels, products.bucketOf);

	const items: (Breakdown | null)[] = [
		barBreakdown(
			"storrelse",
			"Størrelse",
			demandByEventBucket(scoped, SIZE_LABELS, (event) => sizeBucketOf(event.limit)),
			common,
		),
		barBreakdown(
			"uke",
			"Uke i semesteret",
			demandByEventBucket(scoped, WEEK_LABELS, (event) => weekBucketOf(event, starts)),
			common,
		),
		barBreakdown(
			"produkt",
			"Produkt",
			demandByEventBucket(scoped, products.labels, products.bucketOf),
			common,
		),
		barBreakdown(
			"bedriften",
			"Bedriften",
			demandByEventBucket(scoped, COMPANY_KIND_LABELS, companyKindOf),
			common,
		),
		barBreakdown("mat", "Mat", demandByEventBucket(foodEvents, foods.labels, foods.bucketOf), {
			...common,
			acts: (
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
			keepActs: product !== null,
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
								formatNumber(row.unused),
								formatNumber(row.queue),
							])}
						/>
					),
					legend: [
						{ name: "Ledige plasser", color: INSIGHT_LIGHT_COLOR },
						{ name: "Venteliste", color: INSIGHT_ACCENT_COLOR },
					],
					acts: (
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
					keepActs: capBy === "uke",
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
					{ name: "Etterspørsel", color: PRIMARY_SERIES_COLOR, line: true },
					{ name: "Fylte plasser", color: INSIGHT_ACCENT_COLOR, line: true },
				]}
				lastYearLabel="Etterspørsel samme dato i fjor"
				{...seasonActs}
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
				format={formatNumber}
				selectedCode={scope === "all" ? null : semesterCode(scope)}
				season={season}
				height={190}
				legend={[
					{ name: "Ledige plasser", color: INSIGHT_LIGHT_COLOR },
					{ name: "Venteliste og ubesvart tilbud om plass", color: INSIGHT_ACCENT_COLOR },
				]}
			/>
			<Breakdowns items={items} by={params.get("by")} onBy={(by) => params.update({ by })} />
		</>
	);
}
