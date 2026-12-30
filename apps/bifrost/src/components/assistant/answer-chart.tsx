"use client";

import { formatFigure } from "@workspace/shared/utils";
import { BarTrack } from "@workspace/ui/components/bar-track";
import {
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
	ChartTooltipContent,
} from "@workspace/ui/components/chart";
import { Fold } from "@workspace/ui/components/fold";
import { Panel, PanelBody, PanelNote } from "@workspace/ui/components/panel";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import {
	buildTintColor,
	PRIMARY_SERIES_COLOR,
	PRODUCT_COLORS,
} from "@/components/common/chart-colors";
import type { AssistantAnswer } from "./answer";

type Chart = NonNullable<AssistantAnswer["charts"]>[number];
type ChartProps = Readonly<{ chart: Chart }>;

const BAR_HEIGHT = 10;
const MIN_SHADE = 5;
const MAX_SHADE = 45;
const COMPACT_LIMIT = 10_000;
const COMPACT_FIGURE = new Intl.NumberFormat("nb-NO", {
	notation: "compact",
	maximumFractionDigits: 2,
});

const buildSeriesKey = (index: number) => `series${index}`;

const formatCompactFigure = (value: number) =>
	Math.abs(value) < COMPACT_LIMIT ? formatFigure(value) : COMPACT_FIGURE.format(value);

const listFigures = ({ points }: Chart) =>
	points.flatMap(({ values }) => values.filter((value) => value !== null));

function calculateDomain(chart: Chart): [number, number] {
	const figures = listFigures(chart);
	const lowest = Math.min(0, ...figures);
	const highest = Math.max(0, ...figures);
	return [lowest, highest === lowest ? lowest + 1 : highest];
}

function Bars({ chart }: ChartProps) {
	const { series, points, unit } = chart;
	const [lowest, highest] = calculateDomain(chart);
	const range = highest - lowest;
	const isSingle = series.length === 1;
	return (
		<ul className="grid gap-3">
			{points.map(({ label, values }) => (
				<li key={label} className="grid gap-1.5">
					{!isSingle && <span className="font-medium wrap-anywhere">{label}</span>}
					{series.map((name, index) => {
						const value = values[index] ?? null;
						const figure = value ?? 0;
						return (
							<div key={name} className="grid gap-1">
								<div className="flex justify-between gap-3">
									<span className="min-w-0 wrap-anywhere">{isSingle ? label : name}</span>
									<span className="whitespace-nowrap tabular-nums">
										{formatFigure(value, unit)}
									</span>
								</div>
								<BarTrack
									start={(Math.min(0, figure) - lowest) / range}
									width={Math.abs(figure) / range}
									height={BAR_HEIGHT}
									color={PRODUCT_COLORS[index]}
									isNegative={figure < 0}
								/>
							</div>
						);
					})}
				</li>
			))}
		</ul>
	);
}

function Lines({ chart: { title, series, points, unit } }: ChartProps) {
	const config = Object.fromEntries(
		series.map((name, index) => [
			buildSeriesKey(index),
			{ label: name, color: PRODUCT_COLORS[index] },
		]),
	);
	const rows = points.map(({ label, values }) => ({
		label,
		...Object.fromEntries(values.map((value, index) => [buildSeriesKey(index), value])),
	}));
	return (
		<ChartContainer config={config} className="aspect-auto h-56 w-full">
			<LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }} title={title}>
				<CartesianGrid vertical={false} />
				<XAxis
					dataKey="label"
					tickLine={false}
					axisLine={false}
					tickMargin={8}
					minTickGap={16}
					interval="preserveStartEnd"
					padding={{ left: 12, right: 12 }}
				/>
				<YAxis
					width="auto"
					tickLine={false}
					axisLine={false}
					niceTicks="snap125"
					tickFormatter={formatCompactFigure}
				/>
				<ChartTooltip
					content={
						<ChartTooltipContent formatValue={(value) => formatFigure(Number(value), unit)} />
					}
				/>
				{series.length > 1 && (
					<ChartLegend
						itemSorter={null}
						content={<ChartLegendContent className="flex-wrap gap-y-1" />}
					/>
				)}
				{Object.keys(config).map((key) => (
					<Line
						key={key}
						dataKey={key}
						stroke={`var(--color-${key})`}
						strokeWidth={2}
						dot={{ r: 4, fill: `var(--color-${key})`, stroke: "var(--card)", strokeWidth: 2 }}
						activeDot={{ r: 6 }}
						isAnimationActive={false}
					/>
				))}
			</LineChart>
		</ChartContainer>
	);
}

const isLargeChart = (chart: Chart) =>
	listFigures(chart).some((value) => Math.abs(value) >= COMPACT_LIMIT);

const formatGridUnit = (chart: Chart) =>
	[isLargeChart(chart) && "tusen", chart.unit].filter(Boolean).join(" ");

function Grid({ chart }: ChartProps) {
	const { title, series, points } = chart;
	const formatCell = (value: number) => {
		if (!isLargeChart(chart)) return formatFigure(value);
		const thousands = value / 1000;
		return formatFigure(Math.abs(thousands) < 1 ? thousands : Math.round(thousands));
	};
	const figures = listFigures(chart);
	const lowest = Math.min(...figures);
	const range = Math.max(...figures) - lowest || 1;
	const getShade = (value: number) =>
		MIN_SHADE + ((value - lowest) / range) * (MAX_SHADE - MIN_SHADE);
	return (
		<table className="w-full table-fixed border-separate border-spacing-0.5 text-xs tabular-nums">
			<caption className="sr-only">{title}</caption>
			<thead>
				<tr>
					<td className="w-1/4" />
					{series.map((name) => (
						<th key={name} scope="col" className="pb-1 font-medium text-muted-foreground">
							{name}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{points.map(({ label, values }) => (
					<tr key={label}>
						<th scope="row" className="pr-1 text-left font-medium wrap-anywhere">
							{label}
						</th>
						{series.map((name, index) => {
							const value = values[index] ?? null;
							return (
								<td
									key={name}
									className="h-9 rounded-[3px] bg-muted/50 text-center text-foreground"
									style={
										value === null
											? undefined
											: {
													background: buildTintColor(PRIMARY_SERIES_COLOR, getShade(value)),
												}
									}
								>
									{value === null ? (
										<span className="sr-only">{formatFigure(value)}</span>
									) : (
										formatCell(value)
									)}
								</td>
							);
						})}
					</tr>
				))}
			</tbody>
		</table>
	);
}

export function AnswerChart({ chart }: ChartProps) {
	const { kind, title } = chart;
	const isBar = kind === "bar";
	const unit = kind === "grid" ? formatGridUnit(chart) : chart.unit;
	return (
		<Panel
			title={title}
			aside={!isBar && unit && <PanelNote>{unit}</PanelNote>}
			className="ph-no-capture text-sm"
		>
			<PanelBody className="grid grid-cols-1 gap-2">
				{isBar ? (
					<Bars chart={chart} />
				) : (
					<>
						{kind === "line" ? <Lines chart={chart} /> : <Grid chart={chart} />}
						<Fold variant="inline" title="Vis tallene">
							<Bars chart={chart} />
						</Fold>
					</>
				)}
			</PanelBody>
		</Panel>
	);
}
