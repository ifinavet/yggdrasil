const FIGURE = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

export function formatFigure(value: number | null, unit = "") {
	return value === null ? "Mangler tall" : `${FIGURE.format(value)} ${unit}`.trimEnd();
}
