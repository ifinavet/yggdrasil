"use client";

import { colorLegend, defineChart, lineY } from "@tanstack/charts";
import { crosshair } from "@tanstack/charts/crosshair";
import { Chart } from "@tanstack/charts/react";
import { scaleLinear } from "@tanstack/charts/scales/linear";
import { scaleOrdinal } from "@tanstack/charts/scales/ordinal";
import { scalePoint } from "@tanstack/charts/scales/point";
import { tooltip } from "@tanstack/charts/tooltip";
import { formatFigure } from "@workspace/shared/utils";
import { BarTrack } from "@workspace/ui/components/bar-track";
import { Fold } from "@workspace/ui/components/fold";
import { Panel, PanelBody, PanelNote } from "@workspace/ui/components/panel";
import { useMemo } from "react";
import { PRODUCT_COLORS } from "@/components/common/chart-colors";
import type { AssistantAnswer } from "./answer";

type AnswerChartData = NonNullable<AssistantAnswer["charts"]>[number];
type ChartProps = Readonly<{ chart: AnswerChartData }>;

const BAR_HEIGHT = 10;
const LINE_CHART_HEIGHT = 224;
const LINE_CHART_WIDTH = 340;
const COMPACT_LIMIT = 10_000;
const COMPACT_FIGURE = new Intl.NumberFormat("nb-NO", {
	notation: "compact",
	maximumFractionDigits: 2,
});

const formatTick = (value: number) =>
	Math.abs(value) < COMPACT_LIMIT ? formatFigure(value) : COMPACT_FIGURE.format(value);

function calculateDomain({ points }: AnswerChartData): [number, number] {
	const figures = points.flatMap(({ values }) => values.filter((value) => value !== null));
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

function buildLineDefinition(chart: AnswerChartData) {
	const { series, points, unit } = chart;
	const rows = points.flatMap(({ label, values }) =>
		series.map((name, index) => ({ label, name, value: values[index] ?? null })),
	);
	return defineChart({
		marks: [
			lineY(rows, { x: "label", y: "value", z: "name", points: true, strokeWidth: 2 }),
			crosshair({ x: true, y: false }),
		],
		scales: {
			x: {
				scale: () =>
					scalePoint<string>()
						.domain(points.map(({ label }) => label))
						.padding(0.2),
			},
			y: {
				scale: scaleLinear().domain(calculateDomain(chart)),
				nice: true,
				grid: true,
				axis: { ticks: { count: 4, format: formatTick } },
			},
		},
		color: {
			scale: scaleOrdinal<string, string>()
				.domain(series)
				.range(PRODUCT_COLORS.slice(0, series.length)),
			...(series.length > 1 && { legend: colorLegend() }),
		},
		focus: "group-x",
		maxFocusDistance: Number.POSITIVE_INFINITY,
		tooltip: {
			use: tooltip,
			formatGroup: (group) =>
				[
					group[0]?.datum.label,
					...group.map(({ datum }) =>
						series.length > 1
							? `${datum.name}: ${formatFigure(datum.value, unit)}`
							: formatFigure(datum.value, unit),
					),
				].join("\n"),
		},
	});
}

function Lines({ chart }: ChartProps) {
	const definition = useMemo(() => buildLineDefinition(chart), [chart]);
	return (
		<Chart
			definition={definition}
			height={LINE_CHART_HEIGHT}
			initialWidth={LINE_CHART_WIDTH}
			ariaLabel={chart.title}
		/>
	);
}

export function AnswerChart({ chart }: ChartProps) {
	const { kind, title, unit } = chart;
	const isLine = kind === "line";
	return (
		<Panel
			title={title}
			aside={isLine && unit && <PanelNote>{unit}</PanelNote>}
			className="ph-no-capture text-sm"
		>
			<PanelBody className="grid grid-cols-1 gap-2">
				{isLine ? (
					<>
						<Lines chart={chart} />
						<Fold variant="inline" title="Vis tallene">
							<Bars chart={chart} />
						</Fold>
					</>
				) : (
					<Bars chart={chart} />
				)}
			</PanelBody>
		</Panel>
	);
}
