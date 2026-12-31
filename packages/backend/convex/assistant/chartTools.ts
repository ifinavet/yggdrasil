import { formatFigure } from "@workspace/shared/utils";
import type { ModelMessage } from "ai";
import { z } from "zod";
import { defineTool } from "./defineTool";
import type { Chart } from "./schema";

const MAX_CHARTS = 2;
const MAX_TITLE_LENGTH = 50;
const MAX_LABEL_LENGTH = 20;
const MAX_UNIT_LENGTH = 12;
const MAX_SERIES = 3;
const MAX_COLUMNS = 5;
const MAX_COLUMN_LENGTH = 6;
const MIN_POINTS = 2;
const MAX_POINTS = 20;
const GROUPED_FIGURE = /(?<!\d)(\d{1,3}(?:[ \u00a0\u202f.]\d{3}){1,4})(?!\d)(?:[.,](\d+))?/g;
const DECIMAL_FIGURE = /(?<!\d)(\d+)[.,](\d+)/g;
const WHOLE_FIGURE = /(\d+)/g;
const MINUS = /(?<![\p{L}\d])(?:−[ \u00a0]?|-)$/u;

export const CHART_RULES = `Slik lager du diagrammer:
- Ber brukeren om en graf eller et diagram, eller handler svaret om utvikling over minst tre perioder eller sammenligner minst fire ting med tall, henter du tallene først og viser dem med show_chart. Ett enkelt tall, eller to som sammenlignes, skriver du bare.
- Diagrammet vises under svaret med alle tallene. Svaret er da én eller to setninger om det viktigste brukeren skal se, med kildenummer. List aldri opp tallene fra diagrammet i teksten, og skriv ikke om selve diagrammet.
- Bruk tallene akkurat slik du fikk dem. Er perioden ikke ferdig, skriver du «hittil» i navnet, for eksempel «Høst 2026 hittil».`;

const isUnique = (names: readonly string[]) => new Set(names).size === names.length;
const label = z.string().trim().min(1).max(MAX_LABEL_LENGTH);

export const chartInput = z
	.object({
		kind: z
			.enum(["bar", "line", "grid"])
			.describe(
				"line når punktene er perioder, for eksempel semestre, også når brukeren bare ber om en graf. bar når punktene er bedrifter, produkter eller andre ting, eller når brukeren ber om stolper. grid når to inndelinger krysses, for eksempel ukedag og produkt, med én rad per punkt og én kolonne per tallrekke, farget etter størrelse.",
			),
		title: z
			.string()
			.trim()
			.min(1)
			.max(MAX_TITLE_LENGTH)
			.describe("Hva tallene viser, for eksempel «Salg uten mva per semester»."),
		unit: z
			.string()
			.trim()
			.max(MAX_UNIT_LENGTH)
			.optional()
			.describe("Enheten alle tallene har, for eksempel kr eller %. Utelat den for antall."),
		series: z
			.array(label)
			.min(1)
			.max(MAX_COLUMNS)
			.describe(
				`Navn på hver tallrekke, høyst ${MAX_SERIES}. Alle må ha samme enhet. For grid er dette kolonnene, høyst ${MAX_COLUMNS} med navn på høyst ${MAX_COLUMN_LENGTH} tegn, for eksempel «Man». Legg den lengste inndelingen i radene.`,
			),
		points: z
			.array(
				z.object({
					label: label.describe("Perioden eller tingen, forkortet til høyst 20 tegn."),
					values: z
						.array(z.number().nullable())
						.describe("Ett tall per tallrekke, i samme rekkefølge. null når tallet mangler."),
				}),
			)
			.min(MIN_POINTS)
			.max(MAX_POINTS)
			.describe("Perioder i rekkefølge fra eldst til nyest, ellers fra størst til minst."),
	})
	.refine(({ series }) => isUnique(series), "Tallrekkene må ha ulike navn.")
	.refine(
		({ kind, series }) => kind === "grid" || series.length <= MAX_SERIES,
		`Stolper og linjer kan ha høyst ${MAX_SERIES} tallrekker. Bruk grid for flere.`,
	)
	.refine(
		({ kind, series }) =>
			kind !== "grid" || series.every((name) => name.length <= MAX_COLUMN_LENGTH),
		`Kolonnene i grid kan ha navn på høyst ${MAX_COLUMN_LENGTH} tegn.`,
	)
	.refine(
		({ points }) => isUnique(points.map((point) => point.label)),
		"Punktene må ha ulike navn.",
	)
	.refine(
		({ series, points }) => points.every(({ values }) => values.length === series.length),
		"Hvert punkt må ha ett tall per tallrekke.",
	)
	.refine(
		({ series, points }) =>
			series.every((_name, index) =>
				points.some(({ values }) => typeof values[index] === "number"),
			),
		"Hver tallrekke må ha minst ett tall.",
	);

function readText({ content }: ModelMessage) {
	if (typeof content === "string") return content;
	return content
		.map((part) => {
			if (part.type === "text") return part.text;
			return part.type === "tool-result" && part.output.type === "text" ? part.output.value : "";
		})
		.join("\n");
}

function parseFigures(text: string, pattern: RegExp) {
	return [...text.matchAll(pattern)].map(({ index, 1: whole = "", 2: decimals = "0" }) => {
		const figure = Number(`${whole.replaceAll(/\D/g, "")}.${decimals}`);
		return MINUS.test(text.slice(Math.max(0, index - 3), index)) ? -figure : figure;
	});
}

function collectFigures(messages: readonly ModelMessage[]) {
	const text = messages.map(readText).join("\n");
	const ungroupedText = text.replaceAll(GROUPED_FIGURE, "|");
	return new Set([
		...parseFigures(text, GROUPED_FIGURE),
		...parseFigures(ungroupedText, DECIMAL_FIGURE),
		...parseFigures(ungroupedText, WHOLE_FIGURE),
	]);
}

export function formatChart({ kind, title, unit, series, points }: Chart) {
	const lines = points.map(({ label, values }) => {
		const figures = values.map((value, index) =>
			series.length > 1 || kind === "grid"
				? `${series[index]} ${formatFigure(value, unit)}`
				: formatFigure(value, unit),
		);
		return `${label}: ${figures.join(", ")}`;
	});
	return [title, ...lines].join("\n");
}

export function createChartTools(charts: Chart[]) {
	return {
		show_chart: defineTool(
			"Vis tall du allerede har hentet, i et diagram under svaret.",
			chartInput,
			(chart, { messages }) => {
				if (charts.length >= MAX_CHARTS)
					return { text: "Du kan ikke vise flere diagrammer i dette svaret.", outcome: "failed" };
				const figures = collectFigures(messages);
				const unknownPoints = chart.points.filter(({ values }) =>
					values.some((value) => value !== null && !figures.has(value)),
				);
				if (unknownPoints.length > 0)
					return {
						text: `Diagrammet ble ikke laget. Tallene for ${unknownPoints.map((point) => point.label).join(", ")} står ikke i det du har hentet. Hent tallene først, og bruk dem uten å runde av eller regne om. Finnes de ikke, svarer du uten diagram.`,
						outcome: "failed",
					};
				charts.push(chart);
				return { text: "Diagrammet vises under svaret." };
			},
		),
	};
}
