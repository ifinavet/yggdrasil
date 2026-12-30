const ANNOUNCE_SHARE_THRESHOLD = 0.9;

export function CharacterCount({
	id,
	length,
	max,
}: Readonly<{ id?: string; length: number; max: number }>) {
	return (
		<span
			id={id}
			role="status"
			aria-live={length >= max * ANNOUNCE_SHARE_THRESHOLD ? "polite" : "off"}
			className="mt-1.5 block text-right text-xs text-muted-foreground tabular-nums"
		>
			{length} / {max}
		</span>
	);
}
