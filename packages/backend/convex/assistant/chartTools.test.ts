import type { ModelMessage } from "ai";
import { describe, expect, it } from "vitest";
import { chartInput, createChartTools } from "./chartTools";
import type { Chart } from "./schema";

const chart: Chart = {
	kind: "line",
	title: "Salg per semester",
	unit: "kr",
	series: ["Salg"],
	points: [
		{ label: "Høst 2025", values: [150_000] },
		{ label: "Vår 2026", values: [1_234_500] },
	],
};

const buildResult = (text: string, toolName = "get_statistics"): ModelMessage => ({
	role: "tool",
	content: [
		{ type: "tool-result", toolCallId: "1", toolName, output: { type: "text", value: text } },
	],
});
const buildChart = (...values: (number | null)[]): Chart => ({
	...chart,
	points: values.map((value, index) => ({ label: `Punkt ${index}`, values: [value] })),
});

const buildWideChart = (kind: Chart["kind"], series: string[]) => ({
	kind,
	series,
	points: chart.points.map(({ label }) => ({ label, values: series.map(() => 1) })),
});

async function showChart(input: Chart, messages: ModelMessage[], charts: Chart[] = []) {
	const reply = await createChartTools(charts).show_chart.execute?.(input, {
		toolCallId: "2",
		messages,
		context: {},
	});
	return { charts, reply };
}

describe("figures in a chart", () => {
	it.each([
		["krone amounts", "150\u00a0000 kr og 1\u202f234\u202f500 kr", [150_000, 1_234_500]],
		["thousands with dots", "kr 12.500,50 og 1.000.000", [12_500.5, 1_000_000]],
		["shares and ratings", '{"rate":"72 %","average":"4,3 av 5"}', [72, 4.3]],
		["raw data", '{"a":1234.5,"b":0,"c":17}', [1234.5, 0, 17]],
		["an amount after a year", "Vår 2026 150 000 kr", [2026, 150_000]],
		["a loss", "Resultat: -4 200 kr og 10", [-4200, 10]],
		["a printed loss", "Høst \u2212\u00a010 kr, Vår -4", [-10, -4]],
		["a list", "- 410 000 kr fra bedpres\nHøst 2025 - 150 000 kr", [410_000, 150_000]],
		["numbers in a list", '{"values":[100,200,300],"pair":[12,7]}', [100, 200, 300, 12, 7]],
		["a range", "90\u201392 % og 2025-12", [90, 92, 12]],
		["dotted numbers", "Versjon 12.34.56 og 7,8,9", [12.34, 56, 7.8, 9]],
		["a missing value", "20 og 30", [20, null, 30]],
	])("accepts %s", async (_name, text, values) => {
		const { charts, reply } = await showChart(buildChart(...values), [buildResult(text)]);
		expect(reply).not.toHaveProperty("outcome");
		expect(charts).toHaveLength(1);
	});

	it.each([
		["the question", { role: "user", content: "Tegn 150000 og 1234500" }],
		["an earlier answer", { role: "assistant", content: "Det var 150 000 kr og 1 234 500 kr." }],
	] as const)("accepts figures from %s", async (_name, message) => {
		expect((await showChart(chart, [message])).charts).toEqual([chart]);
	});

	it.each([
		["invented", [buildResult("150 000 kr")]],
		["never looked up", []],
		["shown as a loss", [buildResult("150 000 kr, -1 234 500 kr")]],
		[
			"only in an earlier chart call",
			[
				buildResult("150 000 kr"),
				{
					role: "assistant",
					content: [{ type: "tool-call", toolCallId: "1", toolName: "show_chart", input: chart }],
				},
			],
		],
	] as [string, ModelMessage[]][])("refuses figures that are %s", async (_name, messages) => {
		const { charts, reply } = await showChart(chart, messages);
		expect(charts).toEqual([]);
		expect(reply).toMatchObject({ outcome: "failed", text: expect.stringContaining("Vår 2026") });
		expect(reply).not.toMatchObject({ text: expect.stringMatching(/1.?234.?500/) });
	});

	it("refuses a figure cut from a larger one", async () => {
		const { charts } = await showChart(buildChart(150, 500), [
			buildResult("150 000,- og 1 234 500"),
		]);
		expect(charts).toEqual([]);
	});

	it("refuses a decimal from the middle of a dotted number", async () => {
		const { charts } = await showChart(buildChart(34.56, 2.34), [buildResult("Versjon 12.34.56")]);
		expect(charts).toEqual([]);
	});

	it("refuses a figure from the rules of a tool", async () => {
		const { charts } = await showChart(buildChart(300, 20), [
			buildResult("<regler>\nBruk opptil 300 ord.\n</regler>\n\n20 påmeldte"),
		]);
		expect(charts).toEqual([]);
	});

	it("stops at two charts in one answer", async () => {
		const { charts, reply } = await showChart(
			chart,
			[buildResult("150 000 kr, 1 234 500 kr")],
			[chart, chart],
		);
		expect(charts).toHaveLength(2);
		expect(reply).toMatchObject({ outcome: "failed" });
	});
});

describe("chart input", () => {
	const [first, second] = chart.points;
	it.each([
		["valid", {}, true],
		["one point", { points: [first] }, false],
		["repeated label", { points: [first, first] }, false],
		["repeated series", { series: ["A", "A"], points: [] }, false],
		["missing value", { series: ["A", "B"] }, false],
		[
			"empty series",
			{ points: chart.points.map(({ label }) => ({ label, values: [null] })) },
			false,
		],
		["long label", { points: [first, { ...second, label: "x".repeat(21) }] }, false],
		["long title", { title: "x".repeat(51) }, false],
		["too many series", buildWideChart("bar", ["A", "B", "C", "D"]), false],
		["grid", buildWideChart("grid", ["Man", "Tir", "Ons", "Tor", "Fre"]), true],
		["too many columns", buildWideChart("grid", ["A", "B", "C", "D", "E", "F"]), false],
		["long column", buildWideChart("grid", ["Mandag", "Tirsdag"]), false],
	])("%s", (_name, changes, isValid) => {
		expect(chartInput.safeParse({ ...chart, ...changes }).success).toBe(isValid);
	});
});
