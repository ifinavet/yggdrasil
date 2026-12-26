import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageBreadcrumb } from "./page-breadcrumb";

describe("PageBreadcrumb", () => {
	it("links every step except the last, which is the current page", () => {
		const html = renderToStaticMarkup(
			<PageBreadcrumb
				trail={[
					{ label: "Sider", href: "/pages" },
					{ label: "Ny side", href: "/pages/new-page" },
				]}
			/>,
		);

		expect([...html.matchAll(/href="([^"]*)"/g)].map((match) => match[1])).toEqual(["/", "/pages"]);
		expect(html.match(/aria-current="page"/g)).toHaveLength(1);
		expect(html).toMatch(/aria-current="page"[^>]*>Ny side</);
		expect(html.match(/data-slot="breadcrumb-separator"/g)).toHaveLength(2);
	});

	it("takes an element as label and a class for the nav", () => {
		const html = renderToStaticMarkup(
			<PageBreadcrumb className="mb-4" trail={[{ label: <i>Laster</i> }]} />,
		);

		expect(html).toMatch(/^<nav[^>]* class="mb-4"/);
		expect(html).toMatch(/aria-current="page"[^>]*><i>Laster<\/i>/);
	});
});
