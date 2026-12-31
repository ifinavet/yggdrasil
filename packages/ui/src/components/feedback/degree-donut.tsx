"use client";

import { ChartContainer } from "@workspace/ui/components/chart";
import type { Segment } from "@workspace/ui/lib/report-rows";
import { Pie, PieChart } from "recharts";

const getFill = (shade: number) =>
	`color-mix(in oklab, var(--primary-text) ${Math.round(shade * 100)}%, var(--card))`;

export function DegreeDonut({ degrees }: Readonly<{ degrees: readonly Segment[] }>) {
	return (
		<div className="flex items-center gap-4 self-start">
			<ChartContainer aria-hidden config={{}} className="aspect-square w-34 max-w-[38%] flex-none">
				<PieChart>
					<Pie
						data={degrees.map(({ label, count, shade }) => ({ label, count, fill: getFill(shade) }))}
						dataKey="count"
						nameKey="label"
						innerRadius="60%"
						outerRadius="100%"
						startAngle={90}
						endAngle={-270}
						stroke="var(--card)"
						strokeWidth={2}
						isAnimationActive={false}
					/>
				</PieChart>
			</ChartContainer>
			<dl className="grid min-w-0 gap-1.5 text-sm">
				{degrees.map(({ id, label, count, shade }) => (
					<div key={id} className="flex items-center gap-2">
						<span
							aria-hidden
							className="size-3 flex-none rounded-[3px]"
							style={{ background: getFill(shade) }}
						/>
						<dt className="order-last">{label}</dt>
						<dd className="min-w-6 text-right font-semibold tabular-nums">{count}</dd>
					</div>
				))}
			</dl>
		</div>
	);
}
