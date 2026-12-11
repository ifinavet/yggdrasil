export const PRIMARY_SERIES_COLOR = "var(--primary)";
export const MUTED_SERIES_COLOR = "var(--muted-foreground)";
export const ACCENT_SERIES_COLOR = "var(--series-jobs)";
export const INSIGHT_ACCENT_COLOR = "oklch(0.6 0.17 45)";
export const INSIGHT_LIGHT_COLOR = "oklch(0.62 0.07 264)";
export const INSIGHT_NEUTRAL_COLOR = "oklch(0.62 0.01 286)";

const DIMMED_SHARE = 35;
const MIN_HEAT_SHARE = 8;
const LIGHT_TEXT_FROM_HEAT = 0.6;

export function tinted(color: string, share: number) {
	return `color-mix(in oklch, ${color} ${Math.round(share)}%, transparent)`;
}

export function dimmed(color: string) {
	return tinted(color, DIMMED_SHARE);
}

export function heatTint(color: string, heat: number) {
	return tinted(color, Math.max(MIN_HEAT_SHARE, heat * 100));
}

export function needsLightText(heat: number) {
	return heat >= LIGHT_TEXT_FROM_HEAT;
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
