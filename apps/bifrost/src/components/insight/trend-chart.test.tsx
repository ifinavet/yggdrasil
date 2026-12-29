import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TrendSvg } from "./trend-chart";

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
