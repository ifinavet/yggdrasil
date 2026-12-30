import { describe, expect, it } from "vitest";
import { createCompanyHref, parseCompanyDraft } from "./company-draft";

function parseSearchParams(href: string) {
	return Object.fromEntries(new URL(href, "http://localhost").searchParams);
}

describe("company draft", () => {
	it("carries the org number and name from an application to the create form", () => {
		const href = createCompanyHref({ orgNumber: "981 566 378", name: "BEKK CONSULTING AS" });

		expect(href.startsWith("/companies/create-company?")).toBe(true);
		expect(parseCompanyDraft(parseSearchParams(href))).toEqual({
			orgNumber: "981566378",
			name: "BEKK CONSULTING AS",
		});
	});

	it("keeps a name with characters that mean something in a URL", () => {
		const href = createCompanyHref({ orgNumber: "981566378", name: "Å & Ø? AS #1" });

		expect(parseCompanyDraft(parseSearchParams(href)).name).toBe("Å & Ø? AS #1");
	});

	it("starts empty without a draft", () => {
		expect(parseCompanyDraft({})).toEqual({ orgNumber: "", name: "" });
	});

	it("drops an org number that is not valid, and repeated values", () => {
		expect(parseCompanyDraft({ orgNumber: "123456789", name: ["A", "B"] })).toEqual({
			orgNumber: "",
			name: "",
		});
		expect(parseCompanyDraft({ orgNumber: "<script>", name: "  Navet  " })).toEqual({
			orgNumber: "",
			name: "Navet",
		});
	});
});
