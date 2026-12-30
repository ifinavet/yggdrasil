import {
	FieldSkeleton,
	LoadingRegion,
	TableRowsSkeleton,
	TableSkeleton,
} from "@workspace/ui/components/loading-skeletons";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

const count = (html: string, pattern: RegExp) => html.match(pattern)?.length ?? 0;

describe("LoadingRegion", () => {
	it("announces the label and keeps the placeholders out of reach", () => {
		const html = renderToStaticMarkup(
			<LoadingRegion label="Laster ressurser" className="grid">
				<button type="button">Plassholder</button>
			</LoadingRegion>,
		);
		expect(html).toContain('<output class="sr-only">Laster ressurser</output>');
		expect(html).toMatch(/<div inert="" class="grid"><button/);
	});
});

describe("FieldSkeleton", () => {
	it("keeps the touch height on phones unless a height is given", () => {
		expect(renderToStaticMarkup(<FieldSkeleton />)).toContain("max-sm:h-11");
		const tall = renderToStaticMarkup(<FieldSkeleton controlClassName="h-40" />);
		expect(tall).toContain("h-40");
		expect(tall).not.toContain("max-sm:h-11");
	});
});

describe("TableRowsSkeleton", () => {
	it("fills every column and announces loading once", () => {
		const html = renderToStaticMarkup(
			<table>
				<tbody>
					<TableRowsSkeleton columns={4} rows={3} />
				</tbody>
			</table>,
		);
		expect(count(html, /<tr/g)).toBe(3);
		expect(count(html, /<td/g)).toBe(12);
		expect(count(html, /<output/g)).toBe(1);
	});

	it("renders nothing when no rows are expected", () => {
		expect(renderToStaticMarkup(<TableRowsSkeleton columns={4} rows={0} />)).toBe("");
	});
});

describe("TableSkeleton", () => {
	it("shows a head above every column", () => {
		const html = renderToStaticMarkup(<TableSkeleton columns={2} rows={2} />);
		expect(count(html, /<th[ >]/g)).toBe(2);
		expect(count(html, /<td/g)).toBe(4);
	});
});
