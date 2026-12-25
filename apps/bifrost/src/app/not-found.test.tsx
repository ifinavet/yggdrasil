import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import NotFound from "./not-found";

describe("NotFound", () => {
	it("renders the 404 message, the way home and the credited quote", () => {
		const html = renderToStaticMarkup(<NotFound />);

		expect(html).toContain("Siden ble ikke funnet");
		expect(html).toContain('href="/"');
		expect(html).toContain("There are years that ask questions and years that answer.");
		expect(html).toContain("Zora Neale Hurston");
	});
});
