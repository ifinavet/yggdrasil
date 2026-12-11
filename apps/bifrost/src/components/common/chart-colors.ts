export const PRIMARY_SERIES_COLOR = "var(--primary)";
export const MUTED_SERIES_COLOR = "var(--muted-foreground)";
export const INSIGHT_ACCENT_COLOR = "oklch(0.6 0.17 45)";
export const INSIGHT_LIGHT_COLOR = "oklch(0.62 0.07 264)";
export const INSIGHT_NEUTRAL_COLOR = "oklch(0.62 0.01 286)";

export function tinted(color: string, share: number) {
	return `color-mix(in oklch, ${color} ${Math.round(share)}%, transparent)`;
}

export const PRODUCT_COLORS = [
	"oklch(0.3667 0.0606 264.93)",
	"oklch(0.6 0.17 45)",
	"oklch(0.6 0.118 184.7)",
	"oklch(0.72 0.1 264)",
	"oklch(0.75 0.14 85)",
	"oklch(0.58 0.16 350)",
	"oklch(0.62 0.13 140)",
	"oklch(0.55 0.01 286)",
];
