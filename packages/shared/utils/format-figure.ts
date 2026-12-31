const FIGURE_FORMAT = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

export function formatFigure(value: number | null, unit = "") {
	return value === null ? "Mangler tall" : `${FIGURE_FORMAT.format(value)} ${unit}`.trimEnd();
}
