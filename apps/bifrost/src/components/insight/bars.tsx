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
import { INSIGHT_ACCENT_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { formatShare } from "./format";
import { InsightPanel, InsightTable, type Legend } from "./insight-panel";
import { TipMuted, TipSwatch, useTip } from "./tooltip";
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

const THICKNESS_MIN = 5;
const THICKNESS_RANGE = 13;

function barThickness(size: number, biggest: number) {
	return Math.round(THICKNESS_MIN + THICKNESS_RANGE * Math.sqrt(size / Math.max(1, biggest)));
}

export function Track({
	width,
	height,
	color = PRIMARY_SERIES_COLOR,
	average,
	children,
}: Readonly<{
	width: number;
	height: number;
	color?: string;
	average?: number | null;
	children?: ReactNode;
}>) {
	const style: CSSProperties = { height };
	return (
		<div className="bg-muted relative rounded-[3px]" style={style}>
			{children ?? (
				<i
					className="absolute inset-y-0 left-0 rounded-r-[3px]"
					style={{ width: `${Math.min(100, Math.max(0, width * 100))}%`, background: color }}
				/>
			)}
			{average !== null && average !== undefined && (
				<b
					className="border-foreground absolute -top-1 -bottom-1 w-0 border-l-[1.5px] border-dashed"
					style={{ left: `${Math.min(100, average * 100)}%` }}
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
			className="hover:bg-muted focus:bg-muted col-span-3 grid cursor-default grid-cols-subgrid items-center px-4 py-1.5 outline-none max-md:px-3"
			{...tipProps(tip)}
		>
			<div>{label}</div>
			{children}
			<div className="text-right whitespace-nowrap tabular-nums">{value}</div>
		</div>
	);
}

export function Rows({ children }: Readonly<{ children: ReactNode }>) {
	return (
		<div className="grid grid-cols-[minmax(0,190px)_1fr_minmax(76px,auto)] gap-x-3 pt-1 pb-2.5 max-md:grid-cols-[minmax(0,1fr)_80px_minmax(60px,auto)] max-md:gap-x-2 [&:hover>div:not(:hover)]:opacity-45">
			{children}
		</div>
	);
}

function BarRows({
	rows,
	average,
	max = 1,
	what,
	format = formatShare,
	color,
	averageName = "Snitt",
}: Readonly<{
	rows: readonly BarRow[];
	average?: number | null;
	averageName?: string;
	max?: number;
	what: string;
	format?: (value: number) => string;
	color?: string;
}>) {
	const sizes = rows.map((row) => row.seats ?? row.events);
	const biggest = Math.max(...sizes);
	return (
		<Rows>
			{rows.map((row, index) => (
				<RowShell
					key={row.label}
					label={row.label}
					value={row.value === null ? "Ikke målt" : format(row.value)}
					tip={
						<div>
							<b className="font-semibold">{row.label}</b>
							<div>
								{row.value === null ? "Ikke målt" : format(row.value)} {what}
							</div>
							<TipMuted>
								{row.seats === null ? "" : `${formatCount(row.seats)} plasser, `}
								{row.events} arrangementer
							</TipMuted>
							{average !== null && average !== undefined && (
								<div>
									<TipMuted>
										{averageName} {format(average)}
									</TipMuted>
								</div>
							)}
						</div>
					}
				>
					<Track
						width={(row.value ?? 0) / max}
						color={color}
						height={barThickness(sizes[index] ?? 0, biggest)}
						average={average === null || average === undefined ? null : average / max}
					/>
				</RowShell>
			))}
		</Rows>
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

export function thicknessLegend(unit: "plasser" | "arrangementer"): Legend {
	return { name: `Tykkelse: antall ${unit}`, mark: "thickness" };
}

export function barBreakdown(
	key: string,
	title: string,
	rows: readonly BarRow[],
	options: {
		average?: number | null;
		max?: number;
		what: string;
		controls?: ReactNode;
		alwaysShowControls?: boolean;
		format?: (value: number) => string;
		valueLabel?: string;
		averageName?: string;
		color?: string;
	},
): Breakdown | null {
	const filtered = options.alwaysShowControls === true && options.controls !== undefined;
	if (rows.length === 0 && !filtered) return null;
	return {
		key,
		title,
		body:
			rows.length === 0 ? (
				<p className="text-muted-foreground px-4 py-3 text-sm">Ingen arrangementer for valget</p>
			) : (
				<BarRows
					rows={rows}
					average={options.average}
					averageName={options.averageName}
					max={options.max}
					what={options.what}
					format={options.format}
					color={options.color}
				/>
			),
		table: (
			<BarTable title={title} rows={rows} format={options.format} valueLabel={options.valueLabel} />
		),
		controls: options.controls,
		alwaysShowControls: options.alwaysShowControls,
		legend: [
			...(options.average === null || options.average === undefined
				? []
				: [{ name: options.averageName ?? "Snitt", mark: "average" } satisfies Legend]),
			thicknessLegend(rows.some((row) => row.seats !== null) ? "plasser" : "arrangementer"),
		],
	};
}

export function ReminderRows({ rows }: Readonly<{ rows: readonly BarRow[] }>) {
	const biggest = Math.max(...rows.map((row) => row.seats ?? 0));
	return (
		<Rows>
			{rows.map((row) => {
				const attended = row.value ?? 0;
				const left = row.cancelled ?? 0;
				return (
					<RowShell
						key={row.label}
						label={row.label}
						value={formatShare(attended)}
						tip={
							<div>
								<b className="font-semibold">{row.label}</b>
								<div>
									<TipSwatch color={PRIMARY_SERIES_COLOR} />
									{formatShare(attended)} møtte opp av dem som beholdt plassen
								</div>
								<div>
									{row.cancelled === null ? (
										"Avmeldinger ikke målt"
									) : (
										<>
											<TipSwatch color={INSIGHT_ACCENT_COLOR} />
											{formatShare(left)} meldte seg av etterpå
										</>
									)}
								</div>
								<TipMuted>{formatCount(row.seats ?? 0)} hadde plass 2 dager før</TipMuted>
							</div>
						}
					>
						<Track width={0} height={barThickness(row.seats ?? 0, biggest)}>
							<div className="absolute inset-0 flex overflow-hidden rounded-[3px]">
								<i
									style={{
										width: `${attended * (1 - left) * 100}%`,
										background: PRIMARY_SERIES_COLOR,
									}}
								/>
								<i style={{ width: `${left * 100}%`, background: INSIGHT_ACCENT_COLOR }} />
							</div>
						</Track>
					</RowShell>
				);
			})}
		</Rows>
	);
}

export function ReminderTable({ rows }: Readonly<{ rows: readonly BarRow[] }>) {
	return (
		<InsightTable
			head={[
				{ label: "Påminnelse" },
				{ label: "Møtte opp", right: true },
				{ label: "Meldte seg av etterpå", right: true },
				{ label: "Hadde plass 2 dager før", right: true },
				{ label: "Arrangementer", right: true },
			]}
			rows={rows.map((row) => [
				row.label,
				row.value === null ? "Ikke målt" : formatShare(row.value),
				row.cancelled === null || row.cancelled === undefined
					? "Ikke målt"
					: formatShare(row.cancelled),
				formatCount(row.seats ?? 0),
				row.events,
			])}
		/>
	);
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
		<div className="columns-2 gap-4 [&>*]:mb-4 [&>*]:break-inside-avoid">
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
