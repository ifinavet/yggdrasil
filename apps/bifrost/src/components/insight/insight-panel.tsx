"use client";

import { cn } from "@workspace/ui/lib/utils";
import { type ReactNode, useState } from "react";
import { useIsPhone } from "./use-insight-params";

export type Legend = { name: string; color: string; line?: boolean };

export function LegendRow({ items }: Readonly<{ items: readonly Legend[] }>) {
	return (
		<div className="text-muted-foreground flex flex-wrap gap-4 px-4 pb-1 text-[12.5px]">
			{items.map((item) => (
				<span key={item.name} className="inline-flex items-center gap-1.5">
					<i
						aria-hidden
						className={
							item.line ? "inline-block w-3.5 border-t-2" : "inline-block size-2.5 rounded-[2px]"
						}
						style={item.line ? { borderColor: item.color } : { background: item.color }}
					/>
					{item.name}
				</span>
			))}
		</div>
	);
}

export function InsightPanel({
	title,
	acts,
	keepActs = false,
	legend,
	children,
	table,
	className,
}: Readonly<{
	title: ReactNode;
	acts?: ReactNode;
	keepActs?: boolean;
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
				<h2 className="min-w-0 text-sm font-semibold">{title}</h2>
				<div className="ml-auto flex items-center gap-3.5 text-[13px] font-normal">
					{acts && <div className={cn("flex items-center gap-3.5", !keepActs && fade)}>{acts}</div>}
					{table && (
						<button
							type="button"
							className={cn("text-primary hover:underline", fade)}
							onClick={() => setShowTable((value) => !value)}
						>
							{showTable
								? phone
									? "Diagram"
									: "Vis som diagram"
								: phone
									? "Tabell"
									: "Vis som tabell"}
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
				{rows.map((row, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: static table rows
					<tr key={index} className="[&:last-child>td]:border-b-0">
						{row.map((cell, cellIndex) => (
							<td
								// biome-ignore lint/suspicious/noArrayIndexKey: static table cells
								key={cellIndex}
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
