import { formatPercent } from "../products";

const RATING_FORMAT = new Intl.NumberFormat("nb-NO", {
	minimumFractionDigits: 1,
	maximumFractionDigits: 1,
});

export function formatShare(fraction: number) {
	return formatPercent(fraction * 100);
}

export function formatRating(value: number) {
	return RATING_FORMAT.format(value);
}
