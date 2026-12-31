"use client";

import { api } from "@workspace/backend/convex/api";
import {
	type AttendanceRow,
	buildFoodBuckets,
	buildLeadBars,
	buildProductBuckets,
	buildReminderBars,
	buildSeatAcquisitionBars,
	buildWeekBuckets,
	calculateLastYearValue,
	calculateRatio,
	calculateSemesterValues,
	filterProduct,
	filterScopeEvents,
	formatShare,
	formatShortProgramName,
	getAverageTurnout,
	getOutcome,
	type InsightEvent,
	isSameSemester,
	OUTCOME_LABELS,
	poolAttendanceByBucket,
	SIZE_BUCKETS,
	SMALL_PROGRAM,
} from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { formatSemesterCode } from "@workspace/shared/time";
import { BarTrack } from "@workspace/ui/components/bar-track";
import Link from "next/link";
import {
	INSIGHT_ACCENT_COLOR,
	INSIGHT_LIGHT_COLOR,
	INSIGHT_NEUTRAL_COLOR,
	PRIMARY_SERIES_COLOR,
} from "@/components/common/chart-colors";
import { useStableQuery } from "@/hooks/use-stable-query";
import { buildDotBreakdown, sortRowsByMissed } from "./attendance-dots";
import { BarTable, type Breakdown, Breakdowns, RowShell, Rows } from "./bars";
import { FilterSelect } from "./filter-select";
import { calculateCeiling, formatWholePercent } from "./format";
import { buildTrendColumns, getScopeCode, useInsight } from "./insight-context";
import { InsightSkeleton } from "./insight-skeleton";
import { useSeasonFilter } from "./season-filter";
import { TipMuted } from "./tooltip";
import { TrendPanel } from "./trend-chart";

function renderFoodProductFilter(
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
				...buildProductBuckets(events).labels.map((label) => ({ value: label, label })),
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
					label: "Har droppet et arrangement før",
					value: repeat,
					tip: `${formatShare(repeat)} av dem som ikke kom, hadde droppet et annet arrangement tidligere i semesteret`,
				},
				{
					label: "Plassene de samme studentene får",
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
					<BarTrack width={row.value} height={14} color={INSIGHT_ACCENT_COLOR} />
				</RowShell>
			))}
		</Rows>
	);
}

function sortPrograms(rows: readonly AttendanceRow[]) {
	return sortRowsByMissed(rows, ({ seats }) => seats < SMALL_PROGRAM).map((row) => ({
		...row,
		label: formatShortProgramName(row.label),
	}));
}

export function AttendanceTab({ events }: Readonly<{ events: readonly InsightEvent[] }>) {
	const { now, semesters, scope, season, isRunning, open, params } = useInsight();
	const seasonFilter = useSeasonFilter();
	const detail = useStableQuery(api.engagement.insight.attendanceDetail, { now });
	const product = params.get("foodProduct");
	if (!detail) return <InsightSkeleton />;

	const outcomes = calculateSemesterValues(events, semesters, getOutcome);
	const lastYear = calculateLastYearValue(events, now, getOutcome);
	const calculatePercentage = (count: number, seats: number) => {
		const value = calculateRatio(count, seats);
		return value === null ? null : value * 100;
	};
	const outcomeTrend = {
		columns: buildTrendColumns(semesters, isRunning),
		series: [
			{
				key: "onTime",
				name: OUTCOME_LABELS[0],
				color: PRIMARY_SERIES_COLOR,
				values: outcomes.map(({ value }) => calculatePercentage(value.onTime, value.seats)),
			},
			{
				key: "late",
				name: OUTCOME_LABELS[1],
				color: INSIGHT_LIGHT_COLOR,
				values: outcomes.map(({ value }) =>
					value.latenessKnown ? calculatePercentage(value.late, value.seats) : null,
				),
			},
			{
				key: "noShow",
				name: OUTCOME_LABELS[2],
				color: INSIGHT_ACCENT_COLOR,
				values: outcomes.map(({ value }) => calculatePercentage(value.noShows, value.seats)),
			},
			{
				key: "unregistered",
				name: OUTCOME_LABELS[3],
				color: INSIGHT_NEUTRAL_COLOR,
				values: outcomes.map(({ value }) =>
					value.unregistrationsKnown
						? calculatePercentage(value.lateUnregistered, value.seats)
						: null,
				),
			},
		],
		topLabels: outcomes.map(({ value }) => {
			const attended = calculateRatio(value.onTime + value.late, value.seats);
			return attended === null ? null : formatShare(attended);
		}),
		basisLabels: outcomes.map(({ value }) =>
			value.held === 0
				? null
				: `${value.eligible} av ${value.held} arrangementer der vi vet hvem som kom, ${formatCount(value.seats)} påmeldte`,
		),
		lastYear:
			lastYear === null || lastYear.value.seats === 0
				? null
				: {
						value: ((lastYear.value.onTime + lastYear.value.late) / lastYear.value.seats) * 100,
						name: lastYear.semester.year.toString(),
					},
	};
	const turnouts = calculateSemesterValues(events, semesters, getAverageTurnout);
	const lastYearTurnout = calculateLastYearValue(events, now, getAverageTurnout);
	const turnoutTrend = {
		columns: outcomeTrend.columns,
		series: [
			{
				key: "turnout",
				name: "Kom i snitt",
				color: PRIMARY_SERIES_COLOR,
				values: turnouts.map(({ value }) => value.average),
			},
		],
		basisLabels: turnouts.map(({ value }) =>
			value.heldCount === 0
				? null
				: `${value.measuredCount} av ${value.heldCount} arrangementer der vi vet hvor mange som kom`,
		),
		lastYear:
			lastYearTurnout === null || lastYearTurnout.value.average === null
				? null
				: { value: lastYearTurnout.value.average, name: "Kom i snitt" },
	};
	const turnoutMax = calculateCeiling(
		Math.max(1, ...turnouts.map(({ value }) => value.average ?? 0)) * 1.15,
		10,
	);
	const scoped = filterScopeEvents(events, scope);
	const weeks = buildWeekBuckets(events);
	const products = buildProductBuckets(scoped.filter((event) => event.fullyRecorded));
	const foodEvents = filterProduct(scoped, product);
	const foods = buildFoodBuckets(foodEvents.filter((event) => event.fullyRecorded));

	const repeatRows = detail.repeat.filter(
		(entry) => scope === "all" || entry.code === formatSemesterCode(scope),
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
	const repeatShare = calculateRatio(repeatTotals.repeats, repeatTotals.noShows);
	const repeaterShare = calculateRatio(repeatTotals.repeaterSeats, repeatTotals.seats);
	const isOpenSemester = scope !== "all" && isSameSemester(scope, open);
	const kullRows = isOpenSemester ? detail.kull : [];
	const programRows = isOpenSemester ? sortPrograms(detail.program) : [];

	const newcomerEntries = detail.newcomers.filter(
		(entry) => scope === "all" || entry.code === formatSemesterCode(scope),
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
	const newcomerRows: AttendanceRow[] = [
		{
			label: "Første gang",
			attended: newcomerTotals.firstAttended,
			seats: newcomerTotals.firstSeats,
			events: newcomerTotals.events,
		},
		{
			label: "Har vært med før",
			attended: newcomerTotals.returningAttended,
			seats: newcomerTotals.returningSeats,
			events: newcomerTotals.events,
		},
	].filter((row) => row.seats > 0);

	const items: (Breakdown | null)[] = [
		buildDotBreakdown(
			"ventetid",
			{ title: "Dukker folk opp når de får plass sent?", column: "Når de fikk plass" },
			buildLeadBars(scoped),
		),
		buildDotBreakdown(
			"vei",
			{ title: "Dukker folk fra ventelisten opp?", column: "Hvordan de fikk plass" },
			buildSeatAcquisitionBars(scoped),
		),
		buildDotBreakdown(
			"paminnelse",
			{ title: "Hjelper det å sende påminnelse?", column: "Påminnelse 2 dager før" },
			buildReminderBars(scoped),
		),
		buildDotBreakdown(
			"uke",
			{ title: "Dropper flere å komme utover i semesteret?", column: "Uke i semesteret" },
			poolAttendanceByBucket(scoped, weeks.labels, weeks.bucketIndex),
		),
		buildDotBreakdown(
			"produkt",
			{ title: "Hvilke arrangementer dropper folk?", column: "Produkt" },
			sortRowsByMissed(poolAttendanceByBucket(scoped, products.labels, products.bucketIndex)),
		),
		buildDotBreakdown(
			"storrelse",
			{ title: "Dropper flere å komme på store arrangementer?", column: "Størrelse" },
			poolAttendanceByBucket(scoped, SIZE_BUCKETS.labels, SIZE_BUCKETS.bucketIndex),
		),
		buildDotBreakdown(
			"nykommer",
			{ title: "Dukker nye studenter opp?", column: "Studenter" },
			newcomerRows,
		),
		buildDotBreakdown("kull", { title: "Hvilke kull dropper å komme?", column: "Kull" }, kullRows),
		buildDotBreakdown(
			"studieprogram",
			{ title: "Hvilke studieprogram dropper å komme?", column: "Studieprogram" },
			programRows,
		),
		buildDotBreakdown(
			"mat",
			{ title: "Har maten noe å si for om folk kommer?", column: "Mat" },
			sortRowsByMissed(poolAttendanceByBucket(foodEvents, foods.labels, foods.bucketIndex)),
			{
				controls: renderFoodProductFilter(scoped, product, (value) =>
					params.update({ foodProduct: value }),
				),
				alwaysShowControls: product !== null,
			},
		),
		repeatShare === null || repeaterShare === null
			? null
			: {
					key: "gjentatt",
					title: "Er det de samme som dropper å komme?",
					body: <RepeatRows repeat={repeatShare} repeaters={repeaterShare} />,
					table: (
						<BarTable
							title="Gruppe"
							rows={[
								{
									label: "Har droppet et arrangement før",
									value: repeatShare,
									seats: repeatTotals.noShows,
									events: repeatRows.length,
								},
								{
									label: "Plassene de samme studentene får",
									value: repeaterShare,
									seats: repeatTotals.seats,
									events: repeatRows.length,
								},
							]}
						/>
					),
					controls: (
						<Link
							className="text-primary hover:underline"
							href={params.buildHref({ tab: "studenter" })}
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
				title="Hvor mange av de påmeldte kom?"
				kind="bar"
				isStacked
				data={outcomeTrend}
				min={0}
				max={100}
				format={formatWholePercent}
				selectedCode={getScopeCode(scope)}
				season={season}
				height={280}
				lastYearLabel="Kom, samme dato i fjor"
				{...seasonFilter}
			/>
			<TrendPanel
				title="Hvor mange kommer i snitt på et arrangement?"
				kind="bar"
				data={turnoutTrend}
				max={turnoutMax}
				format={(value) => formatCount(Math.round(value))}
				selectedCode={getScopeCode(scope)}
				season={season}
				height={190}
				lastYearLabel="Samme dato i fjor"
			/>
			<Breakdowns
				items={items}
				by={params.get("by")}
				onSelectionChange={(by) => params.update({ by })}
			/>
		</>
	);
}
