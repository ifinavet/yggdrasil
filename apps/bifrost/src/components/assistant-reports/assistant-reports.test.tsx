// @vitest-environment jsdom
import { getFunctionName } from "convex/server";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantReports } from "./assistant-reports";

const { mutate, data } = vi.hoisted(() => ({
	mutate: vi.fn(),
	data: {
		open: undefined as object | undefined,
		handled: undefined as object | undefined,
		counts: undefined as object | undefined,
	},
}));
vi.mock("convex/react", () => ({
	useMutation: () => mutate,
	useQuery: (reference: never, args: { isHandled?: boolean }) => {
		if (getFunctionName(reference).endsWith("countLookups")) return data.counts;
		return args.isHandled ? data.handled : data.open;
	},
}));

const buildReport = (overrides: object = {}) => ({
	reportId: "r1",
	reportedAt: Date.parse("2026-12-28T11:00:00Z"),
	comment: "Prisen er gammel.",
	question: "Hva koster en bedpres?",
	text: "Den koster **30 000 kr** [1].",
	sources: [{ title: "Priser", url: "https://bifrost.example/priser", detail: "Bifrost" }],
	...overrides,
});
const buildList = (reports: object[] = [], hasMore = false) => ({ reports, hasMore });

let page: HTMLDivElement;
let root: Root;

const render = () => act(async () => root.render(<AssistantReports />));

function findButton(name: string) {
	const button = [...page.querySelectorAll("button")].find(
		({ textContent }) => textContent === name,
	);
	if (!button) throw new Error(`No button ${name}`);
	return button;
}

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	data.open = buildList();
	data.handled = buildList();
	data.counts = { answers: 0, lookups: [] };
	mutate.mockReset().mockResolvedValue(null);
	page = document.body.appendChild(document.createElement("div"));
	root = createRoot(page);
});
afterEach(() => {
	act(() => root.unmount());
	page.remove();
	vi.unstubAllGlobals();
});

describe("AssistantReports", () => {
	it("shows the comment, the question and the answer, and marks the report as handled", async () => {
		data.open = buildList([buildReport()]);
		await render();
		for (const text of ["Prisen er gammel.", "Hva koster en bedpres?", "30 000 kr", "1 kilde"])
			expect(page.textContent).toContain(text);
		await act(async () => findButton("Merk som ferdig").click());
		expect(mutate).toHaveBeenCalledWith({ reportId: "r1", isHandled: true });
	});

	it("shows the chart in the answer", async () => {
		const chart = {
			kind: "bar",
			title: "Salg per semester",
			series: ["Salg"],
			points: [
				{ label: "Vår", values: [2] },
				{ label: "Høst", values: [null] },
			],
		};
		data.open = buildList([buildReport({ charts: [chart] })]);
		await render();
		await vi.waitFor(() => expect(page.textContent).toContain("Salg per semester"), 20_000);
	});

	it("opens a handled report again", async () => {
		data.handled = buildList([buildReport({ comment: undefined })]);
		await render();
		await act(async () => {
			const tab = findButton("Ferdige");
			tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
		});
		expect(page.textContent).not.toContain("Hva er feil");
		await act(async () => findButton("Åpne igjen").click());
		expect(mutate).toHaveBeenCalledWith({ reportId: "r1", isHandled: false });
	});

	it("tells when the list is empty, loading or cut off", async () => {
		await render();
		expect(page.textContent).toContain("Ingen åpne meldinger.");
		data.open = undefined;
		await render();
		expect(page.textContent).toContain("Laster meldte feil");
		data.open = buildList([buildReport()], true);
		await render();
		expect(page.textContent).toContain("nyeste vises her.");
	});

	it("shows the counts per lookup", async () => {
		data.counts = {
			answers: 12,
			lookups: [
				{ name: "search_documents", empty: 4, failed: 1 },
				{ name: "get_products", empty: 0, failed: 2 },
			],
		};
		await render();
		expect(page.textContent).toContain("de siste 12 svarene");
		const rows = [...page.querySelectorAll("tbody tr")].map((row) =>
			[...row.querySelectorAll("td")].map(({ textContent }) => textContent),
		);
		expect(rows).toEqual([
			["Søkte i dokumentene", "4", "1"],
			["Hentet produkter", "0", "2"],
		]);
	});

	it.each([
		[0, "Ingen har fått svar ennå."],
		[1, "Alle oppslag i det siste svaret ga resultat."],
		[3, "Alle oppslag i de siste 3 svarene ga resultat."],
	])("explains empty counts after %i answers", async (answers, text) => {
		data.counts = { answers, lookups: [] };
		await render();
		expect(page.textContent).toContain(text);
	});
});
