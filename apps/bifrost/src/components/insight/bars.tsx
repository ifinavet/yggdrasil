"use client";

import type { BarRow } from "@workspace/shared/insight";
import { formatCount } from "@workspace/shared/products";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@workspace/ui/components/select";
import type { CSSProperties, ReactNode } from "react";
import { PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { formatShare } from "./format";
import { InsightPanel, InsightTable, type Legend } from "./insight-panel";
import { useTip } from "./tooltip";
import { useIsPhone } from "./use-insight-params";

export type Breakdown = {
	key: string;
	title: string;
	body: ReactNode;
	table: ReactNode;
	controls?: ReactNode;
	alwaysShowControls?: boolean;
	legend?: readonly Legend[];
};

export type BreakdownControls = Pick<Breakdown, "controls" | "alwaysShowControls">;

export function Track({
	width,
	height,
	color = PRIMARY_SERIES_COLOR,
	marker,
}: Readonly<{
	width: number;
	height: number;
	color?: string;
	marker?: number;
}>) {
	const style: CSSProperties = { height };
	return (
		<div className="bg-muted relative rounded-[3px]" style={style}>
			<i
				className="absolute inset-y-0 left-0 rounded-r-[3px]"
				style={{ width: `${Math.min(100, Math.max(0, width * 100))}%`, background: color }}
			/>
			{marker !== undefined && (
				<b
					className="border-foreground absolute -top-1 -bottom-1 w-0 border-l-[1.5px] border-dashed"
					style={{ left: `${Math.min(100, marker * 100)}%` }}
				/>
			)}
		</div>
	);
}

export function RowShell({
	label,
	value,
	tip,
	children,
}: Readonly<{ label: ReactNode; value: ReactNode; tip: ReactNode; children: ReactNode }>) {
	const tipProps = useTip();
	return (
		<div
			className="hover:bg-muted focus:bg-muted col-span-3 grid cursor-default grid-cols-subgrid items-center px-4 py-1.5 outline-none max-md:col-span-2 max-md:gap-y-1 max-md:px-3"
			{...tipProps(tip)}
		>
			<div className="min-w-0 wrap-break-word">{label}</div>
			<div className="max-md:order-last max-md:col-span-2">{children}</div>
			<div className="text-right whitespace-nowrap tabular-nums">{value}</div>
		</div>
	);
}

export function Rows({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<div className="grid grid-cols-[minmax(0,190px)_1fr_minmax(76px,auto)] gap-x-3 pt-1 pb-2.5 max-md:grid-cols-[minmax(0,1fr)_auto] [&:hover>div:not(:hover)]:opacity-45">
			{children}
		</div>
	);
}

export function BarTable({
	title,
	rows,
	format = formatShare,
	valueLabel = "Andel",
}: Readonly<{
	title: string;
	rows: readonly BarRow[];
	format?: (value: number) => string;
	valueLabel?: string;
}>) {
	const hasSeats = rows.some((row) => row.seats !== null);
	return (
		<InsightTable
			head={[
				{ label: title },
				{ label: valueLabel, right: true },
				...(hasSeats ? [{ label: "Plasser", right: true }] : []),
				{ label: "Arrangementer", right: true },
			]}
			rows={rows.map((row) => [
				row.label,
				row.value === null ? "Ikke målt" : format(row.value),
				...(hasSeats ? [row.seats === null ? "" : formatCount(row.seats)] : []),
				row.events,
			])}
		/>
	);
}

export function rowsBreakdown(rows: readonly unknown[], breakdown: Breakdown): Breakdown | null {
	if (rows.length > 0) return breakdown;
	if (!breakdown.alwaysShowControls || breakdown.controls === undefined) return null;
	return {
		...breakdown,
		body: <p className="text-muted-foreground px-4 py-3 text-sm">Ingen arrangementer for valget</p>,
		legend: undefined,
	};
}

export function Breakdowns({
	items,
	by,
	onBy,
}: Readonly<{
	items: readonly (Breakdown | null)[];
	by: string | null;
	onBy: (key: string) => void;
}>) {
	const phone = useIsPhone();
	const present = items.filter((item): item is Breakdown => item !== null);
	if (present.length === 0) return null;
	if (phone) {
		const chosen = present.find((item) => item.key === by) ?? (present[0] as Breakdown);
		return (
			<InsightPanel
				title={
					<Select value={chosen.key} onValueChange={onBy}>
						<SelectTrigger
							size="sm"
							aria-label="Fordel etter"
							className="h-auto max-w-full min-w-0 justify-start border-0 px-0 py-1 text-left font-semibold whitespace-normal shadow-none"
						>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{present.map((item) => (
								<SelectItem key={item.key} value={item.key}>
									{item.title}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				}
				controls={chosen.controls}
				alwaysShowControls={chosen.alwaysShowControls}
				legend={chosen.legend}
				table={chosen.table}
			>
				{chosen.body}
			</InsightPanel>
		);
	}
	return (
		<div className="gap-4 lg:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
			{present.map((item) => (
				<InsightPanel
					key={item.key}
					title={item.title}
					controls={item.controls}
					alwaysShowControls={item.alwaysShowControls}
					legend={item.legend}
					table={item.table}
				>
					{item.body}
				</InsightPanel>
			))}
		</div>
	);
}
