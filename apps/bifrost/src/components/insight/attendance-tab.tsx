"use client";

import { api } from "@workspace/backend/convex/api";
import {
	attendanceByEventBucket,
	type BarRow,
	eventsInScope,
	filterProduct,
	foodBuckets,
	getAttendance,
	getOutcome,
	gotSeatBars,
	type InsightEvent,
	lastYearValue,
	leadBars,
	OUTCOME_LABELS,
	productBuckets,
	ratio,
	reminderBars,
	SIZE_LABELS,
	sameSemester,
	semesterCode,
	semesterStarts,
	sizeBucket,
	valuesPerSemester,
	WEEK_LABELS,
	weekBucket,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { useQuery } from "convex/react";
import Link from "next/link";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import {
	BarTable,
	type Breakdown,
	Breakdowns,
	barBreakdown,
	ReminderRows,
	ReminderTable,
	RowShell,
	Rows,
	Track,
	thicknessLegend,
} from "./bars";
import { FilterSelect } from "./filter-select";
import { formatShare } from "./format";
import { trendColumns, useInsight } from "./insight-context";
import { useSeasonFilter } from "./season-filter";
import { TipMuted } from "./tooltip";
import { TrendPanel } from "./trend-chart";

function foodProductFilter(
	events: readonly InsightEvent[],
	product: string | null,
	onChange: (value: string | null) => void,
) {
	return (
		<FilterSelect
			label="Produkt"
			value={product}
			options={[
				{ value: null, label: "Alle produkter" },
				...productBuckets(events).labels.map((label) => ({ value: label, label })),
			]}
			onChange={onChange}
		/>
	);
}

function RepeatRows({ repeat, repeaters }: Readonly<{ repeat: number; repeaters: number }>) {
	return (
		<Rows>
			{[
				{
					label: "«Ikke møtt»",
					value: repeat,
					tip: `${formatShare(repeat)} av «Ikke møtt» gjaldt studenter som også hadde «Ikke møtt» tidligere i semesteret`,
				},
				{
					label: "Alle plasser",
					value: repeaters,
					tip: `${formatShare(repeaters)} av alle plasser gikk til de samme studentene`,
				},
			].map((row) => (
				<RowShell
					key={row.label}
					label={row.label}
					value={formatShare(row.value)}
					tip={<TipMuted>{row.tip}</TipMuted>}
				>
					<Track width={row.value} height={14} color={INSIGHT_ACCENT_COLOR} />
				</RowShell>
			))}
		</Rows>
	);
}

export function AttendanceTab({ events }: Readonly<{ events: readonly InsightEvent[] }>) {
	const { now, semesters, scope, season, open, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const detail = useQuery(api.engagement.insight.attendanceDetail, { now });
	const product = params.get("foodProduct");

	const outcomes = valuesPerSemester(events, semesters, getOutcome);
	const lastYear = lastYearValue(events, now, getOutcome);
	const share = (count: number, seats: number) => {
		const value = ratio(count, seats);
		return value === null ? null : value * 100;
	};
	const outcomeTrend = {
		columns: trendColumns(semesters),
		series: [
			{
				key: "onTime",
				name: OUTCOME_LABELS[0],
				color: PRIMARY_SERIES_COLOR,
				values: outcomes.map(({ value }) => share(value.onTime, value.seats)),
			},
			{
				key: "late",
				name: OUTCOME_LABELS[1],
				color: INSIGHT_LIGHT_COLOR,
				values: outcomes.map(({ value }) => share(value.late, value.seats)),
			},
			{
				key: "noShow",
				name: OUTCOME_LABELS[2],
				color: INSIGHT_ACCENT_COLOR,
				values: outcomes.map(({ value }) => share(value.noShows, value.seats)),
			},
			{
				key: "unregistered",
				name: OUTCOME_LABELS[3],
				color: INSIGHT_NEUTRAL_COLOR,
				values: outcomes.map(({ value }) =>
					value.unregistrationsKnown ? share(value.lateUnregistered, value.seats) : null,
				),
			},
		],
		topLabels: outcomes.map(({ value }) => {
			const attended = ratio(value.onTime + value.late, value.seats);
			return attended === null ? null : formatShare(attended);
		}),
		bases: outcomes.map(({ value }) =>
			value.held === 0
				? null
				: `${value.eligible} av ${value.held} arrangementer med fullt registrert oppmøte, ${formatCount(value.seats)} plasser`,
		),
		lastYear:
			lastYear === null || lastYear.value.seats === 0
				? null
				: {
						value: ((lastYear.value.onTime + lastYear.value.late) / lastYear.value.seats) * 100,
						name: lastYear.semester.year.toString(),
					},
	};
	const scoped = eventsInScope(events, scope);
	const starts = semesterStarts(events);
	const average = getAttendance(scoped).rate;
	const common = { average, what: "møtte opp" };
	const products = productBuckets(scoped.filter((event) => event.fullyRecorded));
	const foodEvents = filterProduct(scoped, product);
	const foods = foodBuckets(foodEvents.filter((event) => event.fullyRecorded));

	const repeatRows = (detail?.repeat ?? []).filter(
		(entry) => scope === "all" || entry.code === semesterCode(scope),
	);
	const repeatTotals = repeatRows.reduce(
		(total, entry) => ({
			noShows: total.noShows + entry.noShows,
			repeats: total.repeats + entry.repeats,
			seats: total.seats + entry.seats,
			repeaterSeats: total.repeaterSeats + entry.repeaterSeats,
		}),
		{ noShows: 0, repeats: 0, seats: 0, repeaterSeats: 0 },
	);
	const repeatShare = ratio(repeatTotals.repeats, repeatTotals.noShows);
	const repeaterShare = ratio(repeatTotals.repeaterSeats, repeatTotals.seats);
	const kullRows: BarRow[] =
		scope !== "all" && sameSemester(scope, open)
			? (detail?.kull ?? []).map((entry) => ({
					label: entry.label,
					value: ratio(entry.attended, entry.seats),
					seats: entry.seats,
					events: entry.events,
				}))
			: [];

	const newcomerEntries = (detail?.newcomers ?? []).filter(
		(entry) => scope === "all" || entry.code === semesterCode(scope),
	);
	const newcomerTotals = newcomerEntries.reduce(
		(total, entry) => ({
			firstSeats: total.firstSeats + entry.firstSeats,
			firstAttended: total.firstAttended + entry.firstAttended,
			returningSeats: total.returningSeats + entry.returningSeats,
			returningAttended: total.returningAttended + entry.returningAttended,
			events: total.events + entry.events,
		}),
		{ firstSeats: 0, firstAttended: 0, returningSeats: 0, returningAttended: 0, events: 0 },
	);
	const newcomerRows: BarRow[] = [
		{
			label: "Første arrangement",
			value: ratio(newcomerTotals.firstAttended, newcomerTotals.firstSeats),
			seats: newcomerTotals.firstSeats,
			events: newcomerTotals.events,
		},
		{
			label: "Kommet før",
			value: ratio(newcomerTotals.returningAttended, newcomerTotals.returningSeats),
			seats: newcomerTotals.returningSeats,
			events: newcomerTotals.events,
		},
	].filter((row) => (row.seats ?? 0) > 0);
	const programRows: BarRow[] =
		scope !== "all" && sameSemester(scope, open)
			? (detail?.program ?? []).map((entry) => ({
					label: entry.label,
					value: ratio(entry.attended, entry.seats),
					seats: entry.seats,
					events: entry.events,
				}))
			: [];

	const items: (Breakdown | null)[] = [
		barBreakdown(
			"ventetid",
			"Hvor lenge før arrangementet de fikk plass",
			leadBars(scoped),
			common,
		),
		barBreakdown("vei", "Hvordan de fikk plass", gotSeatBars(scoped), common),
		(() => {
			const rows = reminderBars(scoped);
			if (rows.length === 0) return null;
			return {
				key: "paminnelse",
				title: "Påminnelse 2 dager før",
				body: <ReminderRows rows={rows} />,
				table: <ReminderTable rows={rows} />,
				legend: [
					{ name: "Møtte opp", color: PRIMARY_SERIES_COLOR },
					{ name: "Meldte seg av etterpå", color: INSIGHT_ACCENT_COLOR },
					thicknessLegend("plasser"),
				],
			} satisfies Breakdown;
		})(),
		barBreakdown(
			"uke",
			"Uke i semesteret",
			attendanceByEventBucket(scoped, WEEK_LABELS, (event) => weekBucket(event, starts)),
			common,
		),
		barBreakdown(
			"produkt",
			"Produkt",
			attendanceByEventBucket(scoped, products.labels, products.bucketIndex),
			common,
		),
		barBreakdown(
			"storrelse",
			"Størrelse",
			attendanceByEventBucket(scoped, SIZE_LABELS, (event) => sizeBucket(event.limit)),
			common,
		),
		barBreakdown("nykommer", "Første arrangement eller kommet før", newcomerRows, common),
		barBreakdown("kull", "Kull", kullRows, common),
		barBreakdown("studieprogram", "Studieprogram", programRows, common),
		barBreakdown(
			"mat",
			"Mat",
			attendanceByEventBucket(foodEvents, foods.labels, foods.bucketIndex),
			{
				...common,
				average: getAttendance(foodEvents).rate,
				controls: foodProductFilter(scoped, product, (value) =>
					params.update({ foodProduct: value }),
				),
				alwaysShowControls: product !== null,
			},
		),
		repeatShare === null || repeaterShare === null
			? null
			: {
					key: "gjentatt",
					title: "Ikke møtt flere ganger",
					body: <RepeatRows repeat={repeatShare} repeaters={repeaterShare} />,
					table: groupBarTable([
						{
							label: "«Ikke møtt» fra studenter med tidligere «Ikke møtt»",
							value: repeatShare,
							seats: repeatTotals.noShows,
							events: repeatRows.length,
						},
						{
							label: "Plasser til de samme studentene",
							value: repeaterShare,
							seats: repeatTotals.seats,
							events: repeatRows.length,
						},
					]),
					controls: (
						<Link
							className="text-primary hover:underline"
							href={params.hrefWith({ tab: "studenter" })}
						>
							Vis i Studenter
						</Link>
					),
					alwaysShowControls: false,
				},
	];

	return (
		<>
			<TrendPanel
				title="Hva som skjedde med plassene per semester"
				kind="bar"
				stacked
				data={outcomeTrend}
				min={0}
				max={100}
				format={(value) => `${Math.round(value)} %`}
				selectedCode={scope === "all" ? null : semesterCode(scope)}
				season={season}
				height={280}
				lastYearLabel="Møtte opp samme dato i fjor"
				{...seasonFilter}
			/>
			<Breakdowns items={items} by={params.get("by")} onBy={(by) => params.update({ by })} />
		</>
	);
}

function groupBarTable(rows: readonly BarRow[]) {
	return <BarTable title="Gruppe" rows={rows} />;
}
