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
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { PRODUCT_COLORS } from "@/components/common/chart-colors";
import type { AssistantAnswer } from "./answer";

type Chart = NonNullable<AssistantAnswer["charts"]>[number];

const BAR_HEIGHT = 10;
const MISSING_FIGURE = "Mangler tall";
const COMPACT_LIMIT = 10_000;
const COMPACT_FIGURE = new Intl.NumberFormat("nb-NO", {
	notation: "compact",
	maximumFractionDigits: 2,
});

const buildSeriesKey = (index: number) => `series${index}`;

const formatValue = (value: number | null | undefined, unit?: string) =>
	typeof value === "number" ? formatFigure(value, unit) : MISSING_FIGURE;

const formatTick = (value: number) =>
	Math.abs(value) < COMPACT_LIMIT ? formatFigure(value) : COMPACT_FIGURE.format(value);

function Bars({ chart: { series, points, unit } }: Readonly<{ chart: Chart }>) {
	const figures = points.flatMap(({ values }) => values.filter((value) => value !== null));
	const lowest = Math.min(0, ...figures);
	const range = Math.max(0, ...figures) - lowest || 1;
	const isSingle = series.length === 1;
	return (
		<ul className="grid gap-3">
			{points.map(({ label, values }) => (
				<li key={label} className="grid gap-1.5">
					{!isSingle && <span className="font-medium wrap-anywhere">{label}</span>}
					{series.map((name, index) => {
						const value = values[index] ?? null;
						return (
							<div key={name} className="grid gap-1">
								<div className="flex justify-between gap-3">
									<span className="min-w-0 wrap-anywhere">{isSingle ? label : name}</span>
									<span className="whitespace-nowrap tabular-nums">{formatValue(value, unit)}</span>
								</div>
								<BarTrack
									start={(Math.min(0, value ?? 0) - lowest) / range}
									width={Math.abs(value ?? 0) / range}
									height={BAR_HEIGHT}
									color={PRODUCT_COLORS[index]}
								/>
							</div>
						);
					})}
				</li>
			))}
		</ul>
	);
}

function Trend({ chart: { title, series, points, unit } }: Readonly<{ chart: Chart }>) {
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
				<YAxis width="auto" tickLine={false} axisLine={false} tickFormatter={formatTick} />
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

function FigureTable({ chart: { series, points, unit } }: Readonly<{ chart: Chart }>) {
	return (
		<Table className="tabular-nums">
			<TableHeader>
				<TableRow>
					<TableHead>
						<span className="sr-only">Periode</span>
					</TableHead>
					{series.map((name) => (
						<TableHead key={name} className="text-right">
							{name}
						</TableHead>
					))}
				</TableRow>
			</TableHeader>
			<TableBody>
				{points.map(({ label, values }) => (
					<TableRow key={label}>
						<TableCell>{label}</TableCell>
						{series.map((name, index) => (
							<TableCell key={name} className="text-right">
								{formatValue(values[index], unit)}
							</TableCell>
						))}
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

export function AnswerChart({ chart }: Readonly<{ chart: Chart }>) {
	const { kind, title, unit } = chart;
	const isLine = kind === "line";
	return (
		<Panel
			title={title}
			aside={isLine && unit && <PanelNote>{unit}</PanelNote>}
			className="ph-no-capture text-sm"
		>
			{isLine ? (
				<PanelBody className="grid grid-cols-1 gap-2 px-3 pb-2">
					<Trend chart={chart} />
					<Fold variant="inline" title="Vis tallene">
						<FigureTable chart={chart} />
					</Fold>
				</PanelBody>
			) : (
				<PanelBody>
					<Bars chart={chart} />
				</PanelBody>
			)}
		</Panel>
	);
}
