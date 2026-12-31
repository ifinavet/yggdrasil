"use client";

import { FIRST_TRACKED_SEMESTER, type SeasonFilter } from "@workspace/shared/insight";
import type { EventSemester } from "@workspace/shared/time";
import { formatSemesterCode } from "@workspace/shared/time";
import { useId, useState } from "react";
import { InsightPanel, InsightTable, type Legend } from "./insight-panel";
import { TipMuted, TipSwatch, useTip } from "./tooltip";
import { useIsPhone } from "./use-insight-params";

export type TrendColumn = {
	code: string;
	name: string;
	season: EventSemester;
	open: boolean;
};

type TrendSeries = {
	key: string;
	name: string;
	color: string;
	values: readonly (number | null)[];
};

type ForecastSeries = TrendSeries & { outlined?: boolean };

type TrendData = {
	columns: readonly TrendColumn[];
	series: readonly TrendSeries[];
	basisLabels?: readonly (string | null)[];
	topLabels?: readonly (string | null)[];
	compactTopLabels?: { unit: string; labels: readonly (string | null)[] };
	lastYear?: { value: number; name: string } | null;
	forecast?: readonly ForecastSeries[];
};

type TrendOptions = {
	kind?: "line" | "bar";
	isStacked?: boolean;
	min?: number;
	max: number;
	format: (value: number) => string;
	tickFormat?: (value: number) => string;
	selectedCode?: string | null;
	height?: number;
	isHalfWidth?: boolean;
	season: SeasonFilter;
};

const PHONE_WIDTH = 360;
const PHONE_HEIGHT = 160;
const LEFT = 56;
const PHONE_LEFT = 40;
const RIGHT = 24;
const PHONE_RIGHT = 10;
const TICK_CHAR_WIDTH = 6.4;
const TOP = 14;
const LABELLED_TOP_MARGIN = 26;
const BOTTOM = 24;
const LINE_LABEL_ROOM = 24;
const LABEL_WIDTH = 36;
const TOP_LABEL_GAP = 8;
const OPEN_LABEL_WIDTH = 64;

export const getTrackedIndex = (codes: readonly string[]) =>
	Math.max(0, codes.indexOf(formatSemesterCode(FIRST_TRACKED_SEMESTER)));

function listMeasuredColumns(data: TrendData, season: SeasonFilter) {
	const layers = [...data.series, ...(data.forecast ?? [])];
	const columns = data.columns.map((column, index) => ({ column, index }));
	const tracked = getTrackedIndex(data.columns.map(({ code }) => code));
	const measured = columns.findIndex(({ index }) => layers.some(({ values }) => values[index]));
	return columns
		.slice(measured < 0 ? tracked : Math.min(measured, tracked))
		.filter(({ column }) => season === "all" || column.season === season);
}

function isLabelVisible(
	position: number,
	{
		count,
		slot,
		selectedPosition,
		labelWidth = LABEL_WIDTH,
	}: { count: number; slot: number; selectedPosition: number; labelWidth?: number },
) {
	const step = Math.ceil(labelWidth / slot);
	if (selectedPosition >= 0 && Math.abs(position - selectedPosition) < step)
		return position === selectedPosition;
	return (count - 1 - position) % step === 0;
}

const measureTopLabels = (labels: readonly (string | null)[] = []) =>
	TOP_LABEL_GAP + TICK_CHAR_WIDTH * Math.max(0, ...labels.map((label) => label?.length ?? 0));

function selectTopLabels({ topLabels, compactTopLabels }: TrendData, slot: number) {
	return compactTopLabels && measureTopLabels(topLabels) > slot
		? { topLabels: compactTopLabels.labels, topLabelUnit: compactTopLabels.unit }
		: { topLabels };
}

function getDotRadius(isHovered: boolean, isEmphasized: boolean) {
	if (isHovered) return 6;
	return isEmphasized ? 5 : 3.5;
}

export function TrendSvg({
	data,
	kind = "line",
	isStacked = false,
	min = 0,
	max,
	format,
	tickFormat = format,
	selectedCode = null,
	height = 220,
	isHalfWidth = false,
	season,
}: TrendOptions & { data: TrendData }) {
	const isPhone = useIsPhone();
	const tip = useTip();
	const top = data.topLabels && !isPhone ? LABELLED_TOP_MARGIN : TOP;
	const patternId = useId().replaceAll(":", "");
	const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

	const visible = listMeasuredColumns(data, season);
	const wideWidth = isHalfWidth ? 540 : 1000;
	const width = isPhone ? PHONE_WIDTH : wideWidth;
	const h = isPhone ? PHONE_HEIGHT : height;
	const ticks = isPhone ? [min, max] : [min, (min + max) / 2, max];
	const labelWidth =
		14 + TICK_CHAR_WIDTH * Math.max(...ticks.map((tick) => tickFormat(tick).length));
	const left = Math.max(isPhone ? PHONE_LEFT : LEFT, labelWidth);
	const right = isPhone ? PHONE_RIGHT : RIGHT;
	const slot = (width - left - right) / Math.max(1, visible.length);
	const x = (position: number) => left + (position + 0.5) * slot;
	const y = (value: number) => top + (1 - (value - min) / (max - min)) * (h - top - BOTTOM);
	const openPosition = visible.findIndex(({ column }) => column.open);
	const selectedPosition = visible.findIndex(({ column }) => column.code === selectedCode);
	const labelLayout = { count: visible.length, slot, selectedPosition };
	const { topLabels, topLabelUnit } = isPhone ? {} : selectTopLabels(data, slot);
	const topLabelLayout = { ...labelLayout, labelWidth: measureTopLabels(topLabels) };
	const latestPosition = visible.findIndex(({ index }) => index === data.columns.length - 1);
	const fallbackPosition = openPosition >= 0 ? openPosition : latestPosition;
	const focusPosition = selectedPosition >= 0 ? selectedPosition : fallbackPosition;
	const barWidth = slot * (data.series.length > 1 && !isStacked ? 0.3 : 0.46);

	return (
		<div className="px-3 pt-1 pb-2 max-md:px-1">
			<svg
				viewBox={`0 0 ${width} ${h}`}
				width="100%"
				role="img"
				aria-label="Utvikling per semester"
			>
				<title>Utvikling per semester</title>
				<defs>
					{data.series.map((series, seriesIndex) => (
						<pattern
							key={series.key}
							id={`${patternId}-${seriesIndex}`}
							width="6"
							height="6"
							patternUnits="userSpaceOnUse"
							patternTransform="rotate(45)"
						>
							<rect width="6" height="6" fill="var(--card)" />
							<line x1="0" y1="0" x2="0" y2="6" stroke={series.color} strokeWidth="2.2" />
						</pattern>
					))}
				</defs>
				{selectedPosition >= 0 && (
					<rect
						x={x(selectedPosition) - slot / 2}
						y={top - 8}
						width={slot}
						height={h - top - BOTTOM + 8}
						fill="var(--muted)"
					/>
				)}
				{ticks.map((tick) => (
					<g key={tick}>
						<line x1={left} x2={width - right} y1={y(tick)} y2={y(tick)} stroke="var(--border)" />
						<text
							x={left - 8}
							y={y(tick) + 4}
							textAnchor="end"
							className="fill-muted-foreground text-xs"
						>
							{tickFormat(tick)}
						</text>
					</g>
				))}
				{kind === "line" &&
					data.series.map((series) => {
						const segments: number[][] = [];
						let current: number[] = [];
						visible.forEach(({ index }, position) => {
							if (series.values[index] === null || series.values[index] === undefined) {
								if (current.length) segments.push(current);
								current = [];
							} else current.push(position);
						});
						if (current.length) segments.push(current);
						return segments.map((segment) => (
							<path
								key={`${series.key}-${segment[0]}`}
								d={segment
									.map((position, step) => {
										const value = series.values[visible[position]?.index ?? 0] as number;
										return `${step ? "L" : "M"}${x(position)},${y(value)}`;
									})
									.join("")}
								fill="none"
								stroke={series.color}
								strokeWidth="2"
							/>
						));
					})}
				{visible.map(({ column, index }, position) => {
					const open = column.open;
					const isDimmed = hoveredIndex !== null && hoveredIndex !== position;
					let base = min;
					const marks =
						kind === "bar" ? (
							data.series.map((series, seriesIndex) => {
								const value = series.values[index];
								if (value === null || value === undefined) return null;
								const barLeft =
									isStacked || data.series.length === 1
										? x(position) - barWidth / 2
										: x(position) - barWidth - 1 + seriesIndex * (barWidth + 2);
								const barTop = isStacked ? y(base + value) : y(value);
								const bottom = isStacked ? y(base) : y(min);
								if (isStacked) base += value;
								return (
									<rect
										key={series.key}
										x={barLeft}
										y={barTop}
										width={barWidth}
										height={Math.max(0, bottom - barTop - (isStacked ? 2 : 0))}
										rx="2"
										fill={open ? `url(#${patternId}-${seriesIndex})` : series.color}
										stroke={open ? series.color : "none"}
										opacity={isDimmed ? 0.4 : 1}
									/>
								);
							})
						) : (
							<>
								{hoveredIndex === position && (
									<line
										x1={x(position)}
										x2={x(position)}
										y1={top - 4}
										y2={h - BOTTOM}
										stroke="var(--muted-foreground)"
									/>
								)}
								{data.series.map((series) => {
									const value = series.values[index];
									if (value === null || value === undefined) return null;
									return (
										<circle
											key={series.key}
											cx={x(position)}
											cy={y(value)}
											r={getDotRadius(
												hoveredIndex === position,
												open || position === focusPosition,
											)}
											fill={open ? "var(--card)" : series.color}
											stroke={open ? series.color : "var(--card)"}
											strokeWidth="2"
											opacity={isDimmed ? 0.4 : 1}
										/>
									);
								})}
							</>
						);
					const forecastMarks = (data.forecast ?? []).map((layer) => {
						const value = layer.values[index];
						if (!value) return null;
						const layerTop = y(base + value);
						const layerHeight = Math.max(0, y(base) - layerTop - 2);
						base += value;
						return (
							<rect
								key={layer.key}
								x={x(position) - barWidth / 2}
								y={layerTop}
								width={barWidth}
								height={layerHeight}
								rx="2"
								fill={layer.outlined ? "var(--card)" : layer.color}
								stroke={layer.outlined ? layer.color : "none"}
								strokeDasharray={layer.outlined ? "4 3" : undefined}
								opacity={isDimmed ? 0.4 : 1}
							/>
						);
					});
					const content = (
						<div>
							<b className="font-semibold">
								{column.name}
								{open ? " hittil" : ""}
							</b>
							{data.series.map((series) => {
								const value = series.values[index];
								return (
									<div key={series.key}>
										{data.series.length > 1 && <TipSwatch color={series.color} />}
										{data.series.length > 1 && `${series.name}: `}
										{value === null || value === undefined ? "Ikke målt" : format(value)}
									</div>
								);
							})}
							{(data.forecast ?? []).map((layer) => {
								const value = layer.values[index];
								if (value === null || value === undefined) return null;
								return (
									<div key={layer.key}>
										<TipSwatch color={layer.color} />
										{layer.name}: {format(value)}
									</div>
								);
							})}
							{data.basisLabels?.[index] && <TipMuted>{data.basisLabels[index]}</TipMuted>}
							{open && data.lastYear && (
								<div>
									<TipMuted>Samme dato i fjor: {format(data.lastYear.value)}</TipMuted>
								</div>
							)}
						</div>
					);
					const buildHoverHandlers = (index: number) => ({
						onMouseEnter: () => setHoveredIndex(index),
						onMouseLeave: () => setHoveredIndex(null),
						onFocus: () => setHoveredIndex(index),
						onBlur: () => setHoveredIndex(null),
					});
					return (
						<g key={column.code} {...buildHoverHandlers(position)}>
							{marks}
							{forecastMarks}
							<rect
								x={x(position) - slot / 2}
								y={top - 8}
								width={slot}
								height={h - top - BOTTOM + 8}
								fill="transparent"
								className="outline-none focus-visible:stroke-foreground"
								aria-label={`${column.name}${open ? " hittil" : ""}`}
								{...tip(content)}
							/>
						</g>
					);
				})}
				{data.lastYear && openPosition >= 0 && (
					<line
						x1={x(openPosition) - slot * 0.3}
						x2={x(openPosition) + slot * 0.3}
						y1={y(data.lastYear.value)}
						y2={y(data.lastYear.value)}
						stroke="var(--foreground)"
						strokeWidth="2"
						strokeDasharray="3 2"
						pointerEvents="none"
					/>
				)}
				{topLabelUnit && (
					<text x={left - 8} y={top - 8} textAnchor="end" className="fill-muted-foreground text-xs">
						{topLabelUnit}
					</text>
				)}
				{topLabels &&
					visible.map(({ column, index }, position) => {
						const label = topLabels[index];
						if (!label || !isLabelVisible(position, topLabelLayout)) return null;
						return (
							<text
								key={column.code}
								x={x(position)}
								y={top - 8}
								textAnchor="middle"
								className="fill-foreground text-xs font-medium"
								pointerEvents="none"
							>
								{label}
							</text>
						);
					})}
				{focusPosition >= 0 && data.series.length === 1 && !topLabels && (
					<FocusValue
						data={data}
						kind={kind}
						isStacked={isStacked}
						index={visible[focusPosition]?.index ?? 0}
						position={focusPosition}
						x={x}
						y={y}
						format={format}
					/>
				)}
				{visible.map(
					({ column }, position) =>
						isLabelVisible(position, labelLayout) && (
							<text
								key={column.code}
								x={x(position)}
								y={h - 6}
								textAnchor="middle"
								className={
									position === selectedPosition
										? "fill-foreground text-xs font-medium"
										: "fill-muted-foreground text-xs"
								}
							>
								{column.code}
								{column.open && slot >= OPEN_LABEL_WIDTH ? " hittil" : ""}
							</text>
						),
				)}
			</svg>
		</div>
	);
}

function FocusValue({
	data,
	kind,
	isStacked,
	index,
	position,
	x,
	y,
	format,
}: Readonly<{
	data: TrendData;
	kind: "line" | "bar";
	isStacked: boolean;
	index: number;
	position: number;
	x: (position: number) => number;
	y: (value: number) => number;
	format: (value: number) => string;
}>) {
	const value = data.series[0]?.values[index];
	if (value === null || value === undefined || isStacked) return null;
	const isBelowLastYear = data.lastYear && data.columns[index]?.open && value < data.lastYear.value;
	const lastYearTop =
		data.columns[index]?.open && data.lastYear ? y(data.lastYear.value) : Number.POSITIVE_INFINITY;
	const lineOffset = isBelowLastYear || y(value) < LINE_LABEL_ROOM ? 22 : -12;
	const top = kind === "bar" ? Math.min(y(value), lastYearTop) - 8 : y(value) + lineOffset;
	return (
		<text
			x={x(position)}
			y={top}
			textAnchor="middle"
			className="fill-foreground text-xs font-medium"
			pointerEvents="none"
		>
			{format(value)}
		</text>
	);
}

function listForecastSeries(data: TrendData, season: SeasonFilter) {
	return (data.forecast ?? []).filter((layer) =>
		data.columns.some(
			(column, index) =>
				(season === "all" || column.season === season) && Boolean(layer.values[index]),
		),
	);
}

export function TrendTable({
	data,
	format,
	season,
	lastYearLabel,
}: Readonly<{
	data: TrendData;
	format: (value: number) => string;
	season: SeasonFilter;
	lastYearLabel?: string;
}>) {
	const hasBasisLabels = (data.basisLabels ?? []).some(Boolean);
	const forecastSeries = listForecastSeries(data, season);
	const head = [
		{ label: "Semester" },
		...data.series.map((series) => ({ label: series.name, isRightAligned: true })),
		...forecastSeries.map((layer) => ({ label: layer.name, isRightAligned: true })),
		...(hasBasisLabels ? [{ label: "Grunnlag" }] : []),
	];
	const rows = listMeasuredColumns(data, season).map(({ column, index }) => [
		`${column.name}${column.open ? " hittil" : ""}`,
		...data.series.map((series) => {
			const value = series.values[index];
			return value === null || value === undefined ? "Ikke målt" : format(value);
		}),
		...forecastSeries.map((layer) => {
			const value = layer.values[index];
			return value === null || value === undefined ? "" : format(value);
		}),
		...(hasBasisLabels ? [data.basisLabels?.[index] ?? ""] : []),
	]);
	if (data.lastYear && lastYearLabel && data.columns.some((column) => column.open)) {
		const value = format(data.lastYear.value);
		rows.push(
			data.series.length === 1
				? [lastYearLabel, value, ...forecastSeries.map(() => ""), ...(hasBasisLabels ? [""] : [])]
				: [
						`${lastYearLabel}: ${value}`,
						...data.series.map(() => ""),
						...forecastSeries.map(() => ""),
						...(hasBasisLabels ? [""] : []),
					],
		);
	}
	return <InsightTable headings={head} rows={rows} />;
}

export function buildTrendLegend(
	data: TrendData,
	{
		kind = "line",
		season,
		names,
	}: { kind?: "line" | "bar"; season: SeasonFilter; names?: readonly Legend[] },
): Legend[] {
	const items: Legend[] = [];
	if (data.series.length > 1) {
		items.push(
			...(names ??
				data.series.map(
					(series): Legend => ({
						name: series.name,
						color: series.color,
						mark: kind === "line" ? "line" : "swatch",
					}),
				)),
		);
	}
	const hasOpenColumn = data.columns.some(
		(column) => column.open && (season === "all" || column.season === season),
	);
	if (hasOpenColumn) {
		items.push(
			kind === "bar"
				? { name: "Hittil i semesteret", color: data.series[0]?.color, mark: "hatch" }
				: { name: "Hittil i semesteret", color: data.series[0]?.color, mark: "hollow" },
		);
		if (data.lastYear) items.push({ name: "Samme dato i fjor", mark: "dashed" });
	}
	items.push(
		...listForecastSeries(data, season).map(
			(layer): Legend => ({
				name: layer.name,
				color: layer.color,
				mark: layer.outlined ? "outline" : "swatch",
			}),
		),
	);
	return items;
}

export function TrendPanel({
	title,
	data,
	legend,
	controls,
	alwaysShowControls: areControlsPinned,
	lastYearLabel,
	...options
}: TrendOptions & {
	title: string;
	data: TrendData;
	legend?: readonly Legend[];
	controls?: React.ReactNode;
	alwaysShowControls?: boolean;
	lastYearLabel?: string;
}) {
	if (data.series.every((series) => series.values.every((value) => value === null))) return null;
	return (
		<InsightPanel
			title={title}
			controls={controls}
			alwaysShowControls={areControlsPinned}
			legend={buildTrendLegend(data, { kind: options.kind, season: options.season, names: legend })}
			table={
				<TrendTable
					data={data}
					format={options.format}
					season={options.season}
					lastYearLabel={lastYearLabel}
				/>
			}
		>
			<TrendSvg data={data} {...options} />
		</InsightPanel>
	);
}
