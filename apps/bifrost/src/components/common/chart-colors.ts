export const PRIMARY_SERIES_COLOR = "var(--primary-text)";
export const MUTED_SERIES_COLOR = "var(--muted-foreground)";
export const INSIGHT_ACCENT_COLOR = "oklch(0.6 0.17 45)";
export const INSIGHT_LIGHT_COLOR = "oklch(0.62 0.07 264)";
export const INSIGHT_NEUTRAL_COLOR = "oklch(0.62 0.01 286)";

export function buildTintColor(color: string, share: number) {
	return `color-mix(in oklch, ${color} ${Math.round(share)}%, transparent)`;
}

export const RATING_SHADES = [55, 70, 80, 90, 100].map(
	(share) => `color-mix(in oklch, ${PRIMARY_SERIES_COLOR} ${share}%, var(--card))`,
);

export const PRODUCT_COLORS = [
	PRIMARY_SERIES_COLOR,
	"oklch(0.6 0.17 45)",
	"oklch(0.6 0.118 184.7)",
	"oklch(0.58 0.2 298)",
	"oklch(0.75 0.14 85)",
	"oklch(0.58 0.16 350)",
	"oklch(0.66 0.14 255)",
	"oklch(0.52 0.04 60)",
];

function sortNames(names: Iterable<string>) {
	return [...names].sort((a, b) => a.localeCompare(b, "nb"));
}

export function buildProductColors(names: Iterable<string>, formerNames: Iterable<string> = []) {
	const unique = [...new Set([...sortNames(names), ...sortNames(formerNames)])];
	return new Map(
		unique.map((name, index) => [name, PRODUCT_COLORS[index % PRODUCT_COLORS.length] as string]),
	);
}
