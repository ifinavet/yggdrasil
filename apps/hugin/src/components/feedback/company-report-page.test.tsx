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
	totalResponses: 1,
	questions: [
		{
			key: "toughts",
			type: "text",
			label: "Hva syntes du?",
			required: true,
			answered: 1,
			buckets: [],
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
		answers: [{ id: "1", fieldKey: "toughts", text: "Bra opplegg", visible: true }],
		isDone: true,
		continueCursor: "",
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

it("shows nothing without a valid token", async () => {
	window.history.replaceState(null, "", "/report?topic=comments");
	await render();
	expect(resolve).not.toHaveBeenCalled();
	expect(container.textContent).toContain("Rapporten er ikke tilgjengelig");
});
