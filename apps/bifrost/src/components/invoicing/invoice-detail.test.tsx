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
) {
	vi.mocked(useQuery).mockReturnValue({
		invoice: {
			_id: "invoice",
			kind: "companyApplication",
			companyName: "Solvik AS",
			serviceAt,
			status,
			cancelledForSponsor,
			sentAt: status === "sent" ? serviceAt : undefined,
		},
		preview,
		companyId,
	});
	return renderToStaticMarkup(<InvoiceDetail id={"invoice" as never} />);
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
});
