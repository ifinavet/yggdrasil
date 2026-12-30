import { usePaginatedQuery, useQuery } from "convex/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FinanceOverview } from "./finance-overview";

const navigation = vi.hoisted(() => ({ search: "" }));

vi.mock("convex/react", () => ({
	usePaginatedQuery: vi.fn(),
	useQuery: vi.fn(),
	useMutation: vi.fn(() => vi.fn()),
}));
vi.mock("next/navigation", () => ({
	usePathname: () => "/finance",
	useSearchParams: () => new URLSearchParams(navigation.search),
}));

const NOW = Date.UTC(2026, 11, 25, 12);
const DAY = 86_400_000;
const product = { _id: "p1", name: "Bedpres", category: "event" };

function buildInvoice(companyName: string, overrides: object = {}) {
	return {
		_id: companyName,
		kind: "companyApplication",
		companyName,
		logoUrl: null,
		product,
		status: "pending",
		serviceAt: NOW - DAY,
		amountOre: 1_000_000,
		...overrides,
	};
}

const invoices = {
	pending: [
		buildInvoice("Klar AS"),
		buildInvoice("Mangler AS", { amountOre: undefined, issue: "Mangler pris", product: null }),
		buildInvoice("Kommende AS", { serviceAt: NOW + DAY, amountOre: 2_000_000 }),
	],
	sent: [buildInvoice("Sendt AS", { status: "sent", amountOre: 3_000_000 })],
	cancelled: [buildInvoice("Avbrutt AS", { status: "cancelled" })],
};

function render(search = "", status = "Exhausted", results: Partial<typeof invoices> = invoices) {
	navigation.search = search;
	vi.mocked(usePaginatedQuery).mockImplementation(((
		_query: unknown,
		args: { status: keyof typeof invoices },
	) => ({
		results: results[args.status] ?? [],
		status,
		isLoading: status.startsWith("Loading"),
		loadMore: vi.fn(),
	})) as never);
	return renderToStaticMarkup(<FinanceOverview />).replace(/\u00a0/g, " ");
}

const listCompanies = (html: string) =>
	[...html.matchAll(/after:inset-0"[^>]*>([^<]*)<\/a>/g)].map(([, name]) => name);

describe("FinanceOverview", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: NOW });
		vi.mocked(useQuery).mockReturnValue([product]);
		return () => vi.useRealTimers();
	});

	it.each([
		["", ["Klar AS", "Mangler AS"]],
		["status=upcoming", ["Kommende AS"]],
		["status=sent", ["Sendt AS"]],
		["cancelled=1", ["Klar AS", "Mangler AS", "Avbrutt AS"]],
		["status=sent&cancelled=1", ["Sendt AS", "Avbrutt AS"]],
		["status=junk", ["Klar AS", "Mangler AS"]],
	])("lists the invoices for ?%s", (search, companies) => {
		expect(listCompanies(render(search))).toEqual(companies);
	});

	it("totals every view", () => {
		const html = render();
		const totals = [...html.matchAll(/tabular-nums sm:text-2xl">([^<]*)</g)].map(([, sum]) => sum);
		expect(totals).toEqual(["10 000", "20 000", "30 000"]);
	});

	it("offers to mark only a complete, delivered invoice as sent", () => {
		const html = render();
		expect(html).toContain("Marker fakturaen til Klar AS som sendt");
		expect(html).not.toContain("Marker fakturaen til Mangler AS");
		expect(html).toContain('aria-label="Mangler AS: Mangler pris"');
		expect(render("status=upcoming")).not.toContain("Marker fakturaen");
	});

	it("asks for sent invoices delivered in the chosen semester", () => {
		render("status=sent");
		const args = vi.mocked(usePaginatedQuery).mock.calls.map(([, args]) => args);
		expect(args).toContainEqual({
			status: "sent",
			service: { start: Date.UTC(2026, 6, 31, 22), end: Date.UTC(2026, 11, 31, 23) },
		});
	});

	it("hides totals until every page has loaded", () => {
		const html = render("", "CanLoadMore");
		expect(html).toContain("Laster fakturaer");
		expect(html).not.toContain("10 000");
		expect(listCompanies(html)).toEqual([]);
	});

	it("explains an empty view", () => {
		expect(render("", "Exhausted", {})).toContain("Ingen fakturaer å sende");
	});
});
