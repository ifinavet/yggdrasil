import { formatCount, formatPercent } from "@workspace/shared/products";

const DECIMAL = new Intl.NumberFormat("nb-NO", {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
});

export function formatShare(fraction: number) {
	return formatPercent(fraction * 100);
}

export function formatRating(value: number) {
	return DECIMAL.format(value);
}

export function formatThousands(ore: number) {
	return ore === 0 ? "0" : `${formatCount(ore / 100 / 1000)} 000`;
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

export function formatHours(hours: number) {
	return `${formatCount(hours)} timer`;
}

export function percentCeiling(values: readonly (number | null)[]) {
	return Math.min(100, niceCeiling(Math.max(10, ...values.map((value) => value ?? 0)) + 5, 10));
}
