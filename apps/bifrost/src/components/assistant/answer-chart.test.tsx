// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnswerChart } from "./answer-chart";

const chart = {
	kind: "bar" as const,
	title: "Salg per produkt",
	unit: "kr",
	series: ["Vår", "Høst"],
	points: [
		{ label: "Bedpres", values: [30_000, 1_234_500] },
		{ label: "Annonse", values: [0, null] },
	],
};

let page: HTMLDivElement;
let root: Root;

const listTexts = (selector: string) =>
	[...page.querySelectorAll(selector)].map(({ textContent }) =>
		(textContent ?? "").replaceAll(/\s/g, " "),
	);

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(320);
	vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(220);
	page = document.body.appendChild(document.createElement("div"));
	root = createRoot(page);
});
afterEach(() => {
	act(() => root.unmount());
	page.remove();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("AnswerChart", () => {
	it("lists every figure of a line chart", async () => {
		await act(async () => root.render(<AnswerChart chart={{ ...chart, kind: "line" }} />));
		expect(page.querySelector(".recharts-surface")).not.toBeNull();
		expect(listTexts("li")).toEqual([
			"BedpresVår30 000 krHøst1 234 500 kr",
			"AnnonseVår0 krHøstMangler tall",
		]);
	});

	it("draws bars on both sides of zero", async () => {
		const points = [
			{ label: "Bedpres", values: [30, null] },
			{ label: "Kurs", values: [-10, 0] },
		];
		await act(async () => root.render(<AnswerChart chart={{ ...chart, points }} />));
		expect(listTexts("li")).toEqual(["BedpresVår30 krHøstMangler tall", "KursVår−10 krHøst0 kr"]);
		const bars = [...page.querySelectorAll<HTMLElement>("li i")].map(({ style }) => [
			style.left,
			style.width,
		]);
		expect(bars).toEqual([
			["25%", "75%"],
			["25%", "0%"],
			["0%", "25%"],
			["25%", "0%"],
		]);
	});

	it("shades a grid from the lowest to the highest figure", async () => {
		await act(async () => root.render(<AnswerChart chart={{ ...chart, kind: "grid" }} />));
		expect(listTexts("thead th")).toEqual(["Vår", "Høst"]);
		expect(listTexts("tbody tr")).toEqual(["Bedpres301 235", "Annonse0Mangler tall"]);
		expect(page.textContent).toContain("tusen kr");
		const shades = [...page.querySelectorAll<HTMLElement>("tbody td")].map(
			({ style }) => /(\d+)%/.exec(style.background)?.[1],
		);
		expect(shades).toEqual(["6", "45", "5", undefined]);
	});

	it("keeps small amounts beside large ones in a grid", async () => {
		const points = [{ label: "Bedpres", values: [400, 12_600] }];
		await act(async () => root.render(<AnswerChart chart={{ ...chart, kind: "grid", points }} />));
		expect(listTexts("tbody td")).toEqual(["0,4", "13"]);
	});

	it("names each bar once with a single series", async () => {
		const points = [{ label: "Kurs", values: [0] }];
		await act(async () =>
			root.render(<AnswerChart chart={{ ...chart, series: ["Salg"], points }} />),
		);
		expect(listTexts("li")).toEqual(["Kurs0 kr"]);
	});

	it("leaves a gap in a line where a figure is missing", async () => {
		const points = [10, 20, null, 30, 40].map((value, index) => ({
			label: `Uke ${index}`,
			values: [value],
		}));
		await act(async () =>
			root.render(<AnswerChart chart={{ ...chart, kind: "line", series: ["Salg"], points }} />),
		);
		expect(page.querySelectorAll(".recharts-line-dot")).toHaveLength(4);
		const line = page.querySelector(".recharts-line-curve")?.getAttribute("d");
		expect(line?.match(/M/g)).toHaveLength(2);
	});
});
