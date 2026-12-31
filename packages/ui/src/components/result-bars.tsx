import { BarTrack } from "@workspace/ui/components/bar-track";

const BAR_HEIGHT = 6;

export type ResultBar = {
	id?: string;
	label: string;
	value: string;
	share: number;
	previousShare?: number;
};

export function ResultBars({
	results,
	color,
}: Readonly<{ results: readonly ResultBar[]; color?: string }>) {
	return (
		<dl className="grid content-start gap-4">
			{results.map(({ id, label, value, share, previousShare }) => (
				<div key={id ?? label} className="grid gap-2">
					<div className="flex items-baseline justify-between gap-2 text-sm">
						<dt className="min-w-0 wrap-anywhere text-muted-foreground">{label}</dt>
						<dd className="font-semibold tabular-nums">{value}</dd>
					</div>
					<BarTrack width={share} height={BAR_HEIGHT} marker={previousShare} color={color} />
				</div>
			))}
		</dl>
	);
}
