"use client";

import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Table } from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";
import { type ReactNode, useState } from "react";
import { useIsPhone } from "./use-insight-params";

type LegendMark =
	"swatch" | "line" | "dashed" | "dot" | "hollow" | "hatch" | "outline" | "average" | "text";

export type Legend = { name: string; color?: string; mark?: LegendMark };

const HATCH = (color: string) =>
	`repeating-linear-gradient(45deg, ${color} 0 1.5px, transparent 1.5px 4px)`;

function LegendGlyph({ mark = "swatch", color }: Readonly<{ mark?: LegendMark; color?: string }>) {
	const markColor = color ?? "var(--foreground)";
	if (mark === "line") {
		return (
			<i aria-hidden className="inline-block w-3.5 border-t-2" style={{ borderColor: markColor }} />
		);
	}
	if (mark === "dashed") {
		return (
			<i
				aria-hidden
				className="inline-block w-3.5 border-t-2 border-dashed"
				style={{ borderColor: markColor }}
			/>
		);
	}
	if (mark === "text") return null;
	if (mark === "dot") {
		return (
			<i
				aria-hidden
				className="inline-block size-2.5 rounded-full"
				style={{ background: markColor }}
			/>
		);
	}
	if (mark === "hollow") {
		return (
			<i
				aria-hidden
				className="inline-block size-2.5 rounded-full border-2 bg-card"
				style={{ borderColor: markColor }}
			/>
		);
	}
	if (mark === "hatch") {
		return (
			<i
				aria-hidden
				className="inline-block size-2.5 rounded-[2px] border"
				style={{ borderColor: markColor, backgroundImage: HATCH(markColor) }}
			/>
		);
	}
	if (mark === "outline") {
		return (
			<i
				aria-hidden
				className="inline-block size-2.5 rounded-[2px] border border-dashed"
				style={{ borderColor: markColor }}
			/>
		);
	}
	if (mark === "average") {
		return (
			<i
				aria-hidden
				className="inline-block h-3 border-l-[1.5px] border-dashed"
				style={{ borderColor: markColor }}
			/>
		);
	}
	return (
		<i
			aria-hidden
			className="inline-block size-2.5 rounded-[2px]"
			style={{ background: markColor }}
		/>
	);
}

function LegendRow({ items }: Readonly<{ items: readonly Legend[] }>) {
	if (items.length === 0) return null;
	return (
		<ul className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-1 text-caption max-md:px-3">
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
	alwaysShowControls: areControlsPinned = false,
	legend,
	children,
	table,
}: Readonly<{
	title: ReactNode;
	controls?: ReactNode;
	alwaysShowControls?: boolean;
	legend?: readonly Legend[];
	children: ReactNode;
	table?: ReactNode;
}>) {
	const [isTableShown, setIsTableShown] = useState(false);
	const isPhone = useIsPhone();
	const fade =
		"[@media(hover:hover)]:group-[:not(:hover,:focus-within)]/panel:opacity-0 transition-opacity";
	return (
		<Box as="section" className="group/panel min-w-0">
			<div className="flex min-h-11 items-center gap-3 px-4 pt-3 pb-1 font-semibold max-md:min-h-10 max-md:flex-wrap max-md:gap-y-1.5 max-md:px-3">
				<h2 className="min-w-0 flex-1 text-sm font-semibold max-md:min-w-36">{title}</h2>
				<div className="ml-auto flex shrink-0 items-center gap-3.5 text-caption font-normal whitespace-nowrap max-md:min-w-0 max-md:shrink">
					{controls && (
						<div
							className={cn(
								"flex min-w-0 items-center gap-3.5 max-md:flex-wrap max-md:justify-end max-md:gap-y-1.5",
								!areControlsPinned && fade,
							)}
						>
							{controls}
						</div>
					)}
					{table && (
						<Button
							type="button"
							variant="link"
							size="inline"
							className={fade}
							onClick={() => setIsTableShown((value) => !value)}
						>
							{VIEW_TOGGLE_LABELS[isTableShown ? "chart" : "table"][isPhone ? "short" : "long"]}
						</Button>
					)}
				</div>
			</div>
			{isTableShown && table ? (
				<div className="overflow-x-auto pb-2">{table}</div>
			) : (
				<>
					{legend && <LegendRow items={legend} />}
					{children}
				</>
			)}
		</Box>
	);
}

export function InsightTable({
	headings,
	rows,
}: Readonly<{
	headings: readonly { label: string; isRightAligned?: boolean }[];
	rows: readonly (readonly ReactNode[])[];
}>) {
	return (
		<Table className="border-collapse tabular-nums">
			<thead>
				<tr>
					{headings.map((cell) => (
						<th
							key={cell.label}
							className={cn(
								"border-b px-4 py-2 text-left text-caption font-normal whitespace-nowrap text-muted-foreground",
								cell.isRightAligned && "text-right",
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
								key={headings[cellIndex]?.label}
								className={cn(
									"border-b px-4 py-2",
									headings[cellIndex]?.isRightAligned && "text-right",
								)}
							>
								{cell}
							</td>
						))}
					</tr>
				))}
			</tbody>
		</Table>
	);
}
