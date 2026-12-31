import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompanyReportPage } from "./company-report-page";

const { resolve } = vi.hoisted(() => ({ resolve: vi.fn() }));
const TOKEN_HASH = `#token=${"a".repeat(43)}`;
const REPORT = {
	eventTitle: "Teknisk kveld",
	eventStart: 0,
	companyName: "Fjordbyte",
	companyLogoUrl: null,
	totalResponses: 2,
	questions: [
		{
			key: "toughts",
			type: "text",
			label: "Hva syntes du?",
			required: true,
			answered: 2,
			buckets: [],
		},
		{
			key: "satisfaction",
			type: "rating",
			label: "Hvordan var det?",
			required: true,
			answered: 2,
			buckets: [
				{ value: "5", label: "5", count: 1 },
				{ value: "1", label: "1", count: 1 },
			],
		},
	],
};

vi.mock("convex/react", () => ({ useAction: () => resolve }));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("next/navigation", () => ({
	usePathname: () => window.location.pathname,
	useSearchParams: () => new URLSearchParams(window.location.search),
}));

let container: HTMLDivElement;
let root: Root;
const render = () => act(async () => root.render(<CompanyReportPage />));
const click = (name: string) =>
	act(async () =>
		[...container.querySelectorAll("button")]
			.find(({ textContent }) => textContent === name)
			?.click(),
	);

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	Element.prototype.scrollIntoView = vi.fn();
	resolve.mockResolvedValue({
		report: REPORT,
		answers: [
			{
				id: "1",
				fieldKey: "toughts",
				text: "Bra opplegg",
				visible: true,
				filterValues: { rating: "high" },
			},
			{
				id: "2",
				fieldKey: "toughts",
				text: "For langt",
				visible: true,
				filterValues: { rating: "low" },
			},
		],
		filters: [
			{
				id: "rating",
				questionKey: "satisfaction",
				options: [
					{ value: "high", label: "4 og 5" },
					{ value: "low", label: "1 til 3" },
				],
			},
		],
	});
	window.history.replaceState(null, "", `/report${TOKEN_HASH}`);
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

it("keeps the access token while the topic changes", async () => {
	await render();
	await click("Hva sa de?");
	expect(window.location.search + window.location.hash).toBe(`?topic=comments${TOKEN_HASH}`);
	await render();
	expect(container.querySelector("h2")?.textContent).toBe("Hva sa de?");
	await click("Oversikt");
	expect(window.location.search + window.location.hash).toBe(TOKEN_HASH);
	expect(resolve).toHaveBeenCalledOnce();
});

it("opens the topic in the link", async () => {
	window.history.replaceState(null, "", `/report?topic=comments${TOKEN_HASH}`);
	await render();
	expect(container.textContent).toContain("Bra opplegg");
	expect(container.querySelector("h2")?.textContent).toBe("Hva sa de?");
});

it("keeps the filter and the access token in the link", async () => {
	window.history.replaceState(null, "", `/report?topic=comments&rating=low${TOKEN_HASH}`);
	await render();
	expect(container.textContent).toContain("For langt");
	expect(container.textContent).not.toContain("Bra opplegg");
	const { length } = window.history;
	await click("4 og 5");
	await render();
	expect(window.location.search + window.location.hash).toBe(
		`?topic=comments&rating=high${TOKEN_HASH}`,
	);
	expect(window.history).toHaveLength(length);
	expect(container.textContent).toContain("Bra opplegg");
	expect(container.textContent).not.toContain("For langt");
});

it.each([
	{
		name: "an error",
		mock: () => resolve.mockRejectedValue(new Error("offline")),
		text: "Prøv igjen",
	},
	{ name: "a closed link", mock: () => resolve.mockResolvedValue(null), text: "ikke tilgjengelig" },
])("explains $name", async ({ mock, text }) => {
	mock();
	await render();
	expect(container.textContent).toContain(text);
});

it("shows nothing without a valid token", async () => {
	window.history.replaceState(null, "", "/report?topic=comments");
	await render();
	expect(resolve).not.toHaveBeenCalled();
	expect(container.textContent).toContain("Rapporten er ikke tilgjengelig");
});
