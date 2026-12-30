import { Sheet } from "@workspace/ui/components/sheet";
import { useQuery } from "convex/react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { InvoiceDetail } from "./invoice-detail";

vi.mock("convex/react", () => ({ useQuery: vi.fn(), useMutation: vi.fn(() => vi.fn()) }));

const serviceAt = new Date("2026-12-18T12:00:00Z").getTime();

function render(
	status: "pending" | "sent" | "cancelled",
	preview: object,
	cancelledForSponsor?: boolean,
	companyId?: string,
	product: object | null = null,
) {
	vi.mocked(useQuery).mockReturnValue({
		invoice: {
			_id: "invoice",
			kind: "companyApplication",
			companyName: "Solvik AS",
			serviceAt,
			status,
			cancelledForSponsor,
			product,
			sentAt: status === "sent" ? serviceAt : undefined,
		},
		preview,
		companyId,
	});
	return renderToStaticMarkup(
		<Sheet open>
			<InvoiceDetail id={"invoice" as never} />
		</Sheet>,
	);
}

const findBadges = (html: string) => html.match(/data-slot="badge"/g) ?? [];

describe("InvoiceDetail", () => {
	beforeEach(() => {
		vi.useFakeTimers({ now: new Date("2026-12-25T12:00:00Z") });
		return () => vi.useRealTimers();
	});

	it("links the name to a company that still exists", () => {
		expect(render("sent", { kind: "cancel" }, false, "company")).toContain(
			'href="/companies/company"',
		);
		expect(render("sent", { kind: "cancel" })).not.toContain('href="/companies/');
	});

	it("labels only a cancelled invoice", () => {
		expect(findBadges(render("pending", { kind: "cancel" }))).toHaveLength(0);
		expect(findBadges(render("sent", { kind: "cancel" }))).toHaveLength(0);
		const cancelled = render("cancelled", { kind: "cancel" });
		expect(findBadges(cancelled)).toHaveLength(1);
		expect(cancelled).toContain("Avbrutt");
	});

	it("offers the start date for a cancelled invoice that may already be sent", () => {
		const html = render("cancelled", {
			kind: "reconcile",
			error: "Startdatoen for hovedsponsoravtalen er ikke bekreftet.",
			company: { _id: "company", name: "Solvik AS" },
		});
		expect(html).toContain("skal ikke faktureres");
		expect(html).toContain("velg først datoen Solvik AS ble hovedsponsor");
		expect(html).toContain("Velg startdato");
		expect(html).not.toContain("Avbryt faktura");
	});

	it("asks for the start date without ruling out an invoice cancelled for the sponsor", () => {
		const html = render(
			"cancelled",
			{
				kind: "reconcile",
				error: "Startdatoen for hovedsponsoravtalen er ikke bekreftet.",
				company: { _id: "company", name: "Solvik AS" },
			},
			true,
		);
		expect(html).toContain("Velg datoen Solvik AS ble hovedsponsor");
		expect(html).toContain("Velg startdato");
		expect(html).not.toContain("skal ikke faktureres");
	});

	it("offers the start date and no way to mark as sent while the invoice is held", () => {
		const html = render("pending", {
			kind: "reconcile",
			error: "Startdatoen for hovedsponsoravtalen er ikke bekreftet.",
			company: { _id: "company", name: "Solvik AS" },
		});
		expect(html).toContain("Arrangement, levert 18.12.2026");
		expect(html).toContain("Velg startdato");
		expect(html).toContain("Avbryt faktura");
		expect(html).not.toContain("Marker som sendt");
	});

	it.each([
		["a price", "price", { _id: "p1", name: "Bedpres" }, "Sett pris", "/finance/products/p1"],
		["a product", "product", null, "Velg produkt", "/finance/products/tag"],
	])("links to where %s is set", (_case, missing, product, label, href) => {
		const html = render(
			"pending",
			{ kind: "fail", error: "Arrangementet mangler et produkt med pris.", missing },
			false,
			undefined,
			product,
		);
		expect(html).toContain(label);
		expect(html).toContain(`href="${href}"`);
	});

	it("offers no fix link when the company is gone", () => {
		const html = render("pending", { kind: "fail", error: "Fant ikke bedriften." });
		expect(html).toContain("Fant ikke bedriften.");
		expect(html).not.toContain("/finance/products");
	});

	it("shows each field once and only marks a delivered invoice", () => {
		const details = {
			customer: { name: "Solvik AS", organizationNumber: "912000018", ehfInvoice: true },
			invoiceText: "Bedpres med Solvik",
			line: { description: "Bedpres", unitPrice: 3_000_050, vatRate: 25 },
		};
		const html = render("pending", { kind: "ready", details, serviceAt });
		expect(html).toContain("Kopier organisasjonsnummer");
		expect(html).not.toContain("Faktura-e-post");
		expect(html).not.toContain("Deres referanse");
		expect(html).toContain("Marker som sendt");
		vi.setSystemTime(new Date("2026-12-01T12:00:00Z"));
		const upcoming = render("pending", { kind: "ready", details, serviceAt });
		expect(upcoming).toContain("Kan merkes som sendt etter 18.12.2026");
		expect(upcoming).not.toContain("Marker som sendt");
	});
});
