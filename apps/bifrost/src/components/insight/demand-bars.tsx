"use client";

import { calculateRatio, type DemandRow } from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import { INSIGHT_ACCENT_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import {
	type Breakdown,
	type BreakdownControls,
	RowShell,
	Rows,
	selectRowsBreakdown,
} from "./bars";
import { formatPerTenSeats, isUnknownLabel } from "./format";
import { InsightTable, type Legend } from "./insight-panel";
import { TipMuted } from "./tooltip";

const UNUSED_COLOR = "var(--border)";

const LEGEND: readonly Legend[] = [
	{ name: "Ville ha plass", color: PRIMARY_SERIES_COLOR },
	{ name: "Ledig", color: UNUSED_COLOR },
	{ name: "Flere enn det var plass til", color: INSIGHT_ACCENT_COLOR },
];

export function sortRowsByDemand(rows: readonly DemandRow[]) {
	const calculateDemandRatio = (row: DemandRow) => calculateRatio(row.wanted, row.seats) ?? 0;
	return [...rows].sort(
		(a, b) =>
			Number(isUnknownLabel(a)) - Number(isUnknownLabel(b)) ||
			calculateDemandRatio(b) - calculateDemandRatio(a),
	);
}

export function calculateDemandSegments(demand: number, scale: number) {
	return {
		wanted: Math.min(demand, 1) / scale,
		unused: Math.max(0, 1 - demand) / scale,
		over: Math.max(0, demand - 1) / scale,
	};
}

function DemandBar({ demand, scale }: Readonly<{ demand: number; scale: number }>) {
	const { wanted, unused, over } = calculateDemandSegments(demand, scale);
	return (
		<div className="flex h-4 overflow-hidden rounded-r-[3px]">
			<i style={{ width: `${wanted * 100}%`, background: PRIMARY_SERIES_COLOR }} />
			<i style={{ width: `${unused * 100}%`, background: UNUSED_COLOR }} />
			<i
				className={over > 0 ? "border-l-2 border-card" : undefined}
				style={{ width: `${over * 100}%`, background: INSIGHT_ACCENT_COLOR }}
			/>
		</div>
	);
}

function DemandRows({ rows }: Readonly<{ rows: readonly DemandRow[] }>) {
	const scale = Math.max(1, ...rows.map((row) => calculateRatio(row.wanted, row.seats) ?? 0));
	return (
		<Rows>
			{rows.map((row) => {
				const demand = calculateRatio(row.wanted, row.seats) ?? 0;
				return (
					<RowShell
						key={row.label}
						label={row.label}
						value={<span className="font-semibold">{formatPerTenSeats(demand)}</span>}
						tip={
							<div>
								<b className="font-semibold">{row.label}</b>
								<div>
									{formatCount(row.wanted)} ville ha {formatCount(row.seats)} plasser
								</div>
								<TipMuted>{row.events} arrangementer</TipMuted>
							</div>
						}
					>
						<DemandBar demand={demand} scale={scale} />
					</RowShell>
				);
			})}
		</Rows>
	);
}

export function buildDemandBreakdown(
	key: string,
	{ title, column }: { title: string; column: string },
	rows: readonly DemandRow[],
	controls: BreakdownControls = {},
): Breakdown | null {
	return selectRowsBreakdown(rows, {
		key,
		title,
		body: <DemandRows rows={rows} />,
		table: (
			<InsightTable
				headings={[
					{ label: column },
					{ label: "Ville ha plass", isRightAligned: true },
					{ label: "Plasser", isRightAligned: true },
					{ label: "Arrangementer", isRightAligned: true },
				]}
				rows={rows.map((row) => [
					row.label,
					formatCount(row.wanted),
					formatCount(row.seats),
					row.events,
				])}
			/>
		),
		legend: LEGEND,
		...controls,
	});
}
