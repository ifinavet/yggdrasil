import type { ReportQuestion } from "@workspace/shared/feedback/report";
import { cn } from "@workspace/ui/lib/utils";

const CHART_HEIGHT = 96;
const MIN_HEIGHT = 3;

export function RatingColumns({
	question: { buckets, low, high },
}: Readonly<{ question: ReportQuestion }>) {
	const columns = [...buckets].sort((a, b) => Number(a.value) - Number(b.value));
	const largest = Math.max(1, ...columns.map(({ count }) => count));
	return (
		<div className="grid gap-2 text-center text-xs text-muted-foreground tabular-nums">
			<dl className="grid auto-cols-fr grid-flow-col items-end gap-1.5">
				{columns.map(({ value, label, count }) => (
					<div key={value} className="grid gap-1">
						<dt className="order-last">{label}</dt>
						<dd className="grid gap-1 font-medium text-foreground">
							{count}
							<span
								aria-hidden
								className={cn("rounded-t-[3px]", count > 0 ? "bg-primary-text" : "bg-border")}
								style={{ height: Math.max(MIN_HEIGHT, (count / largest) * CHART_HEIGHT) }}
							/>
						</dd>
					</div>
				))}
			</dl>
			{(low || high) && (
				<p className="flex justify-between gap-4 text-left">
					<span>{low}</span>
					<span className="text-right">{high}</span>
				</p>
			)}
		</div>
	);
}
