const FIGURE = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

export function formatFigure(value: number, unit = "") {
	return `${FIGURE.format(value)} ${unit}`.trimEnd();
}
