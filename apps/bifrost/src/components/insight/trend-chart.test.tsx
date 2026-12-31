import { listInsightSemesters } from "@workspace/shared/insight";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { buildTrendColumns } from "./insight-context";
import { TrendSvg, TrendTable } from "./trend-chart";

vi.mock("next/navigation", () => ({}));

function renderTrendPoint(value: number) {
	const html = renderToStaticMarkup(
		<TrendSvg
			data={{
				columns: [{ code: "H26", name: "Høst 2026", season: "høst", open: false }],
				series: [{ key: "share", name: "Andel", color: "black", values: [value] }],
			}}
			max={100}
			format={(shown) => `${shown} prosent`}
			tickFormat={String}
			season="all"
		/>,
	);
	const label = html.match(/<text[^>]* y="([\d.]+)"[^>]*>\d+ prosent</)?.[1];
	const dot = html.match(/<circle[^>]* cy="([\d.]+)"/)?.[1];
	return { label: Number(label), dot: Number(dot) };
}

describe("TrendSvg", () => {
	it("puts the value above the dot, but below it at the top of the chart", () => {
		const middle = renderTrendPoint(50);
		expect(middle.label).toBeLessThan(middle.dot);
		const highest = renderTrendPoint(100);
		expect(highest.label).toBeGreaterThan(highest.dot);
	});
});

describe("trend columns", () => {
	const columns = buildTrendColumns(listInsightSemesters(Date.parse("2026-12-10T10:00Z")), false);
	const buildData = (measuredCodes: readonly string[]) => ({
		columns,
		series: [
			{
				key: "share",
				name: "Andel",
				color: "black",
				values: columns.map(({ code }) => (measuredCodes.includes(code) ? 50 : null)),
			},
		],
	});
	const listCodes = (measuredCodes: readonly string[]) =>
		[
			...renderToStaticMarkup(
				<TrendTable data={buildData(measuredCodes)} format={String} season="all" />,
			).matchAll(/(Våren|Høsten) (\d{4})/g),
		].map(([, season, year]) => `${season?.[0]}${year?.slice(2)}`);

	it.each([
		{ name: "våren 2024 when nothing older is measured", codes: ["H25", "V26"], first: "V24" },
		{ name: "våren 2024 when nothing is measured", codes: [], first: "V24" },
		{ name: "the oldest measured semester", codes: ["V16", "H26"], first: "V16" },
	])("start at $name", ({ codes, first }) => {
		const shownCodes = listCodes(codes);
		expect(shownCodes[0]).toBe(first);
		expect(shownCodes.at(-1)).toBe("H26");
	});

	it("keep room between the labels, and always name the newest and the selected", () => {
		const html = renderToStaticMarkup(
			<TrendSvg
				data={buildData(["V13", "H26"])}
				max={100}
				format={String}
				season="all"
				selectedCode="V18"
				isHalfWidth
			/>,
		);
		const labels = [...html.matchAll(/>([VH]\d{2})<\/text>/g)].map(([, code]) => code);
		expect(labels).toContain("V18");
		expect(labels).toContain("H26");
		expect(labels).not.toContain("H17");
		expect(labels.length).toBeLessThan(columns.length / 2);
	});

	const renderTopLabels = (count: number) =>
		renderToStaticMarkup(
			<TrendSvg
				data={{
					...buildData(columns.map(({ code }) => code)),
					columns: columns.slice(-count),
					topLabels: columns.slice(-count).map(() => "544 000 kr"),
					compactTopLabels: {
						unit: "tusen kr",
						labels: columns.slice(-count).map(() => "544"),
					},
				}}
				kind="bar"
				max={100}
				format={String}
				season="all"
			/>,
		);
	const countText = (html: string, text: string) => html.split(`>${text}</text>`).length - 1;

	it("name every amount in thousands once the full amounts no longer fit", () => {
		const fullAmounts = renderTopLabels(6);
		expect(countText(fullAmounts, "544 000 kr")).toBe(6);
		expect(countText(fullAmounts, "tusen kr")).toBe(0);
		const compactAmounts = renderTopLabels(columns.length);
		expect(countText(compactAmounts, "544")).toBe(columns.length);
		expect(countText(compactAmounts, "544 000 kr")).toBe(0);
		expect(countText(compactAmounts, "tusen kr")).toBe(1);
	});
});
