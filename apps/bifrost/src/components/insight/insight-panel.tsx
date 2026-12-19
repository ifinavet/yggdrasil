"use client";

import { cn } from "@workspace/ui/lib/utils";
import { type ReactNode, useState } from "react";
import { useIsPhone } from "./use-insight-params";

export type LegendMark =
	| "swatch"
	| "line"
	| "dashed"
	| "hollow"
	| "hatch"
	| "average"
	| "thickness";

export type Legend = { name: string; color?: string; mark?: LegendMark };

const HATCH = (color: string) =>
	`repeating-linear-gradient(45deg, ${color} 0 1.5px, transparent 1.5px 4px)`;

function LegendGlyph({ mark = "swatch", color }: Readonly<{ mark?: LegendMark; color?: string }>) {
	const ink = color ?? "var(--foreground)";
	if (mark === "line") {
		return <i aria-hidden className="inline-block w-3.5 border-t-2" style={{ borderColor: ink }} />;
	}
	if (mark === "dashed") {
		return (
			<i
				aria-hidden
				className="inline-block w-3.5 border-t-2 border-dashed"
				style={{ borderColor: ink }}
			/>
		);
	}
	if (mark === "hollow") {
		return (
			<i
				aria-hidden
				className="bg-card inline-block size-2.5 rounded-full border-2"
				style={{ borderColor: ink }}
			/>
		);
	}
	if (mark === "hatch") {
		return (
			<i
				aria-hidden
				className="inline-block size-2.5 rounded-[2px] border"
				style={{ borderColor: ink, backgroundImage: HATCH(ink) }}
			/>
		);
	}
	if (mark === "average") {
		return (
			<i
				aria-hidden
				className="inline-block h-3 border-l-[1.5px] border-dashed"
				style={{ borderColor: ink }}
			/>
		);
	}
	if (mark === "thickness") {
		return (
			<svg aria-hidden width="16" height="12" viewBox="0 0 16 12" className="shrink-0">
				<rect x="0" y="0" width="16" height="2" rx="1" fill={ink} />
				<rect x="0" y="4" width="16" height="3" rx="1.5" fill={ink} />
				<rect x="0" y="8.5" width="16" height="3.5" rx="1.75" fill={ink} />
			</svg>
		);
	}
	return (
		<i aria-hidden className="inline-block size-2.5 rounded-[2px]" style={{ background: ink }} />
	);
}

export function LegendRow({ items }: Readonly<{ items: readonly Legend[] }>) {
	if (items.length === 0) return null;
	return (
		<ul className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 px-4 pb-1 text-[12.5px] max-md:px-3">
			{items.map((item) => (
				<li key={item.name} className="inline-flex items-center gap-1.5">
					<LegendGlyph mark={item.mark} color={item.color} />
					{item.name}
				</li>
			))}
		</ul>
	);
}

const VIEW_TOGGLE_LABELS = {
	chart: { short: "Diagram", long: "Vis som diagram" },
	table: { short: "Tabell", long: "Vis som tabell" },
} as const;

export function InsightPanel({
	title,
	controls,
	alwaysShowControls = false,
	legend,
	children,
	table,
	className,
}: Readonly<{
	title: ReactNode;
	controls?: ReactNode;
	alwaysShowControls?: boolean;
	legend?: readonly Legend[];
	children: ReactNode;
	table?: ReactNode;
	className?: string;
}>) {
	const [showTable, setShowTable] = useState(false);
	const phone = useIsPhone();
	const fade =
		"[@media(hover:hover)]:group-[:not(:hover,:focus-within)]/panel:opacity-0 transition-opacity";
	return (
		<section
			className={cn(
				"group/panel bg-card text-card-foreground min-w-0 rounded-lg border",
				className,
			)}
		>
			<div className="flex min-h-11 items-center gap-3 px-4 pt-3 pb-1 font-semibold max-md:min-h-10 max-md:px-3">
				<h2 className="min-w-0 flex-1 text-sm font-semibold">{title}</h2>
				<div className="ml-auto flex shrink-0 items-center gap-3.5 text-[13px] font-normal whitespace-nowrap">
					{controls && (
						<div className={cn("flex items-center gap-3.5", !alwaysShowControls && fade)}>
							{controls}
						</div>
					)}
					{table && (
						<button
							type="button"
							className={cn("text-primary hover:underline", fade)}
							onClick={() => setShowTable((value) => !value)}
						>
							{VIEW_TOGGLE_LABELS[showTable ? "chart" : "table"][phone ? "short" : "long"]}
						</button>
					)}
				</div>
			</div>
			{showTable && table ? (
				<div className="overflow-x-auto pb-2">{table}</div>
			) : (
				<>
					{legend && <LegendRow items={legend} />}
					{children}
				</>
			)}
		</section>
	);
}

export function DataTable({
	head,
	rows,
	className,
}: Readonly<{
	head: readonly { label: string; right?: boolean }[];
	rows: readonly (readonly ReactNode[])[];
	className?: string;
}>) {
	return (
		<table className={cn("w-full border-collapse tabular-nums", className)}>
			<thead>
				<tr>
					{head.map((cell) => (
						<th
							key={cell.label}
							className={cn(
								"text-muted-foreground border-b px-4 py-2 text-left text-[13px] font-normal whitespace-nowrap",
								cell.right && "text-right",
							)}
						>
							{cell.label}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map((row) => (
					<tr key={row.join("|")} className="[&:last-child>td]:border-b-0">
						{row.map((cell, cellIndex) => (
							<td
								key={head[cellIndex]?.label}
								className={cn("border-b px-4 py-2", head[cellIndex]?.right && "text-right")}
							>
								{cell}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}
