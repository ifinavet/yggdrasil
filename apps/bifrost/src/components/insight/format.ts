import { formatCount, formatPercent } from "@workspace/shared/products";
import { HOUR_MS } from "@workspace/shared/time";
import { formatDistanceStrict } from "date-fns";
import { nb } from "date-fns/locale";

const DECIMAL = new Intl.NumberFormat("nb-NO", {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
});

const SHORT_DECIMAL = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

export function formatShortDecimal(value: number) {
	return SHORT_DECIMAL.format(value);
}

export function formatHours(hours: number) {
	return formatDistanceStrict(0, hours * HOUR_MS, { locale: nb });
}

export function formatShare(fraction: number) {
	return formatPercent(fraction * 100);
}

export function wholePercent(value: number) {
	return `${Math.round(value)} %`;
}

export function formatRating(value: number) {
	return DECIMAL.format(value);
}

export function percentValues(values: readonly (number | null)[]) {
	return values.map((value) => (value === null ? null : value * 100));
}

export function axisRange(
	values: readonly (number | null | undefined)[],
	{ floor = 0, ceiling = 100, step = 10, pad = 5 } = {},
) {
	const present = values.filter((value): value is number => value !== null && value !== undefined);
	if (present.length === 0) return { min: floor, max: ceiling };
	const min = Math.max(floor, Math.floor((Math.min(...present) - pad) / step) * step);
	const max = Math.ceil((Math.max(...present) + pad) / step) * step;
	return { min, max: Math.max(min + step, Math.min(max, ceiling)) };
}

export function niceCeiling(value: number, step: number) {
	return Math.max(step, Math.ceil(value / step) * step);
}

export function percentCeiling(values: readonly (number | null)[]) {
	return Math.min(100, niceCeiling(Math.max(10, ...values.map((value) => value ?? 0)) + 5, 10));
}

export function ratingFloor(values: readonly (number | null)[]) {
	const lowest = Math.min(3, ...values.filter((value): value is number => value !== null));
	return Math.max(1, Math.floor(lowest));
}

export function formatPerTenSeats(demand: number) {
	return `${formatCount(Math.round(demand * 10))} per 10 plasser`;
}

export function isUnknownLabel({ label }: { label: string }) {
	return label.startsWith("Ukjent ");
}
