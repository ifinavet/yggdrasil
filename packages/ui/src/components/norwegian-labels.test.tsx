import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Breadcrumb } from "./breadcrumb";
import { Calendar } from "./calendar";

describe("Norwegian labels", () => {
	it("names the breadcrumb", () => {
		expect(renderToStaticMarkup(<Breadcrumb />)).toContain('aria-label="Brødsmulesti"');
	});

	it("writes the calendar in Norwegian", () => {
		const html = renderToStaticMarkup(<Calendar defaultMonth={new Date(2026, 4, 1)} />);
		expect(html).toContain("mai 2026");
		expect(html).toContain('lang="nb');
		expect(html).not.toMatch(/Previous|Next Month|Monday/);
	});
});
