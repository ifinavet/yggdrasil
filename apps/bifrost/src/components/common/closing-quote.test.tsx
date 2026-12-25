import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ClosingQuote from "./closing-quote";

describe("ClosingQuote", () => {
	it("renders the quote with its attribution", () => {
		const html = renderToStaticMarkup(<ClosingQuote />);

		expect(html).toContain("There are years that ask questions and years that answer.");
		expect(html).toContain("Zora Neale Hurston, <cite>Their Eyes Were Watching God</cite>, 1937");
	});
});
