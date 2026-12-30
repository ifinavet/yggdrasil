import { usePaginatedQuery } from "convex/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { InvoicesTable } from "./invoices-table";

vi.mock("convex/react", () => ({
	usePaginatedQuery: vi.fn(),
	useMutation: vi.fn(() => vi.fn()),
}));

const invoice = {
	_id: "invoice",
	companyName: "Fjordkraft Konsulent",
	kind: "event",
	status: "pending",
	serviceAt: Date.UTC(2026, 0, 15),
	amountOre: 1_000_000,
};

function render(status: string, results: unknown[]) {
	vi.mocked(usePaginatedQuery).mockReturnValue({
		results,
		status,
		isLoading: status.startsWith("Loading"),
		loadMore: vi.fn(),
	} as never);
	return renderToStaticMarkup(<InvoicesTable />);
}

describe("InvoicesTable", () => {
	it("shows skeletons for the first page", () => {
		const html = render("LoadingFirstPage", []);
		expect(html).toContain("Laster fakturagrunnlag");
		expect(html).toContain('data-slot="skeleton"');
		expect(html).not.toContain("Vis flere");
	});

	it("keeps the loaded invoices while fetching more", () => {
		const html = render("LoadingMore", [invoice]);
		expect(html).toContain("Fjordkraft Konsulent");
		expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Vis flere/);
		expect(html).not.toContain('data-slot="skeleton"');
	});
});
