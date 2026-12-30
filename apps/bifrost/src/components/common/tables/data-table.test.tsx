import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import BaseDataTable from "./data-table";

type Student = { name: string; year: number };

const columns = [
	{ accessorKey: "name", header: "Navn" },
	{ accessorKey: "year", header: "År" },
];

const render = (data: Student[] | undefined) =>
	renderToStaticMarkup(
		<BaseDataTable columns={columns} data={data} loadingRows={3} emptyMessage="Ingen studenter" />,
	);

describe("BaseDataTable", () => {
	it("shows the headings over skeleton rows while the data loads", () => {
		const html = render(undefined);
		expect(html).toContain("Navn");
		expect(html.match(/data-slot="skeleton"/g)).toHaveLength(6);
		expect(html).not.toContain("Ingen studenter");
	});

	it("shows the empty message only once the data has loaded", () => {
		const html = render([]);
		expect(html).toContain("Ingen studenter");
		expect(html).not.toContain('data-slot="skeleton"');
	});

	it("shows the rows without skeletons", () => {
		const html = render([{ name: "Kari Nordmann", year: 2 }]);
		expect(html).toContain("Kari Nordmann");
		expect(html).not.toContain('data-slot="skeleton"');
		expect(html).not.toContain("Ingen studenter");
	});
});
