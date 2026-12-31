"use client";

import { type AttendanceRow, calculateRatio, formatShare } from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { cn } from "@workspace/ui/lib/utils";
import { INSIGHT_ACCENT_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { type Breakdown, type BreakdownControls, selectRowsBreakdown } from "./bars";
import { isUnknownLabel } from "./format";
import { InsightTable, type Legend } from "./insight-panel";
import { TipMuted, useTip } from "./tooltip";

const PITCH = 13;
const DOT = 10;
const RING = 7;
const LAYOUTS = {
	tall: { lanes: 5, maxDots: 150 },
	compact: { lanes: 2, maxDots: 60 },
} as const;
const MAX_TALL_ROWS = 6;

function pickLayout(rows: readonly AttendanceRow[]) {
	return rows.length > MAX_TALL_ROWS ? LAYOUTS.compact : LAYOUTS.tall;
}

export function calculateDotStep(maxSeats: number, maxDots: number) {
	let magnitude = 1;
	while (true) {
		for (const base of [1, 2, 5]) {
			if (maxSeats <= base * magnitude * maxDots) return base * magnitude;
		}
		magnitude *= 10;
	}
}

export function countMissed({ seats, attended, cancelled = 0 }: AttendanceRow) {
	return seats - attended - cancelled;
}

export function sortRowsByMissed(
	rows: readonly AttendanceRow[],
	isLast: (row: AttendanceRow) => boolean = isUnknownLabel,
) {
	const calculateMissedShare = (row: AttendanceRow) =>
		calculateRatio(countMissed(row), row.seats) ?? 0;
	return [...rows].sort(
		(a, b) =>
			Number(isLast(a)) - Number(isLast(b)) || calculateMissedShare(b) - calculateMissedShare(a),
	);
}

export function countDots(row: AttendanceRow, step: number) {
	const total = Math.max(1, Math.round(row.seats / step));
	const counts = {
		missed: countMissed(row),
		attended: row.attended,
		cancelled: row.cancelled ?? 0,
	};
	const dots = { missed: 0, attended: 0, cancelled: 0 };
	const shares = (["missed", "attended", "cancelled"] as const)
		.filter((outcome) => counts[outcome] > 0)
		.map((outcome) => {
			const share = (counts[outcome] * total) / row.seats;
			dots[outcome] = Math.floor(share);
			return { outcome, remainder: share - dots[outcome] };
		})
		.sort((a, b) => b.remainder - a.remainder);
	const left = total - dots.missed - dots.attended - dots.cancelled;
	for (const { outcome } of shares.slice(0, left)) dots[outcome] += 1;
	return dots;
}

function findStep(rows: readonly AttendanceRow[]) {
	return calculateDotStep(Math.max(1, ...rows.map((row) => row.seats)), pickLayout(rows).maxDots);
}

function drawDots(from: number, count: number, lanes: number) {
	return Array.from({ length: count }, (_, offset) => {
		const index = from + offset;
		const x = Math.floor(index / lanes) * PITCH + DOT / 2;
		const y = (index % lanes) * PITCH + DOT / 2;
		return `M${x} ${y}h0`;
	}).join("");
}

function Dots({
	row,
	step,
	lanes,
	columns,
}: Readonly<{ row: AttendanceRow; step: number; lanes: number; columns: number }>) {
	const { missed, attended, cancelled } = countDots(row, step);
	const laneLength = Math.ceil((missed + attended + cancelled) / lanes);
	const width = laneLength * PITCH;
	const cancelledPath = drawDots(missed + attended, cancelled, lanes);
	return (
		<svg
			aria-hidden
			viewBox={`0 0 ${width} ${lanes * PITCH}`}
			className="block shrink-0"
			style={{ width: `calc((100% - 9.5rem) * ${laneLength / columns})`, maxWidth: width }}
			fill="none"
			strokeLinecap="round"
			strokeWidth={DOT}
		>
			<path d={drawDots(0, missed, lanes)} stroke={INSIGHT_ACCENT_COLOR} />
			<path d={drawDots(missed, attended, lanes)} stroke={PRIMARY_SERIES_COLOR} />
			<path d={cancelledPath} stroke={PRIMARY_SERIES_COLOR} />
			<path d={cancelledPath} stroke="var(--card)" strokeWidth={RING} />
		</svg>
	);
}

function DotRow({
	row,
	step,
	lanes,
	columns,
}: Readonly<{ row: AttendanceRow; step: number; lanes: number; columns: number }>) {
	const tip = useTip();
	const missed = countMissed(row);
	const compact = lanes === LAYOUTS.compact.lanes;
	return (
		<div
			className={cn(
				"grid cursor-default items-center gap-x-4 px-4 outline-none hover:bg-muted focus:bg-muted max-md:px-3 @max-lg:grid-cols-1 @max-lg:gap-y-1.5 @max-lg:py-2",
				compact ? "grid-cols-[240px_minmax(0,1fr)] py-1.5" : "grid-cols-[170px_minmax(0,1fr)] py-3",
			)}
			{...tip(
				<div>
					<b className="font-semibold">{row.label}</b>
					<div>
						{formatCount(missed)} av {formatCount(row.seats)} påmeldte kom ikke
					</div>
					{row.cancelled !== undefined && <div>{formatCount(row.cancelled)} meldte seg av</div>}
					<TipMuted>{row.events} arrangementer</TipMuted>
				</div>,
			)}
		>
			<div
				className={cn(
					"@max-lg:flex @max-lg:items-baseline @max-lg:justify-between @max-lg:gap-3",
					compact && "flex items-center justify-between gap-3",
				)}
			>
				<div>{row.label}</div>
				<div
					className={cn(
						"font-semibold whitespace-nowrap tabular-nums",
						compact ? "text-base" : "text-2xl leading-tight @max-lg:text-xl",
					)}
				>
					{formatShare(calculateRatio(missed, row.seats) ?? 0)}
				</div>
			</div>
			<div className="flex min-w-0 items-center gap-3">
				<Dots row={row} step={step} lanes={lanes} columns={columns} />
				<span className="font-medium whitespace-nowrap tabular-nums">
					{formatCount(row.seats)} påmeldte
				</span>
			</div>
		</div>
	);
}

function DotRows({ rows }: Readonly<{ rows: readonly AttendanceRow[] }>) {
	const { lanes } = pickLayout(rows);
	const step = findStep(rows);
	const columns = Math.max(
		1,
		...rows.map((row) => {
			const { missed, attended, cancelled } = countDots(row, step);
			return Math.ceil((missed + attended + cancelled) / lanes);
		}),
	);
	return (
		<div className="@container pb-2.5">
			{rows.map((row) => (
				<DotRow key={row.label} row={row} step={step} lanes={lanes} columns={columns} />
			))}
		</div>
	);
}

function DotTable({ label, rows }: Readonly<{ label: string; rows: readonly AttendanceRow[] }>) {
	const hasCancelled = rows.some((row) => row.cancelled !== undefined);
	return (
		<InsightTable
			headings={[
				{ label },
				{ label: "Kom ikke, andel", isRightAligned: true },
				{ label: "Kom ikke", isRightAligned: true },
				...(hasCancelled ? [{ label: "Meldte seg av", isRightAligned: true }] : []),
				{ label: "Påmeldte", isRightAligned: true },
				{ label: "Arrangementer", isRightAligned: true },
			]}
			rows={rows.map((row) => [
				row.label,
				formatShare(calculateRatio(countMissed(row), row.seats) ?? 0),
				formatCount(countMissed(row)),
				...(hasCancelled ? [formatCount(row.cancelled ?? 0)] : []),
				formatCount(row.seats),
				row.events,
			])}
		/>
	);
}

function buildDotLegend(rows: readonly AttendanceRow[]): Legend[] {
	const step = findStep(rows);
	return [
		{ name: "Kom ikke", color: INSIGHT_ACCENT_COLOR, mark: "dot" },
		{ name: "Kom", color: PRIMARY_SERIES_COLOR, mark: "dot" },
		...(rows.some((row) => row.cancelled !== undefined)
			? [{ name: "Meldte seg av", color: PRIMARY_SERIES_COLOR, mark: "hollow" } satisfies Legend]
			: []),
		...(step > 1
			? [{ name: `Én prikk er ${formatCount(step)} påmeldte`, mark: "text" } satisfies Legend]
			: []),
	];
}

export function buildDotBreakdown(
	key: string,
	{ title, column }: { title: string; column: string },
	rows: readonly AttendanceRow[],
	controls: BreakdownControls = {},
): Breakdown | null {
	return selectRowsBreakdown(rows, {
		key,
		title,
		body: <DotRows rows={rows} />,
		table: <DotTable label={column} rows={rows} />,
		legend: buildDotLegend(rows),
		...controls,
	});
}
