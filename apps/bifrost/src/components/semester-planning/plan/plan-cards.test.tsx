import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PlanCards } from "./plan-cards";
import type { PlanDay, PlanEventRow, PlanRow } from "./plan-days";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/products/product-name", () => ({ ProductName: () => "Presentasjon" }));

const DATE = "2027-02-09";
const NOBODY = { helpers: [] };
const TEAM = {
	responsibleName: "Sara Kristiansen",
	helpers: [
		{ userId: "ola", name: "Ola Nordmann" },
		{ userId: "kari", name: "Kari Hansen" },
	],
	orgResponsibleName: "Nora Berg",
};

function createApplicationDay(team: object): PlanDay {
	const row = { _id: "row", companyName: "Solvik AS", status: "confirmed", ...team };
	return { kind: "assigned", date: DATE, row: row as unknown as PlanRow };
}

function createEventDay(team: object): PlanDay {
	const event = {
		_id: "event",
		eventId: "event",
		title: "Kurs",
		companyName: "Solvik AS",
		...team,
	};
	return { kind: "event", date: DATE, event: event as unknown as PlanEventRow, isExtraDay: false };
}

const renderNames = (day: PlanDay) =>
	[
		...renderToStaticMarkup(<PlanCards days={[day]} showContactDetails={false} />).matchAll(
			/<span class="truncate">([^<]*)<\/span>/g,
		),
	].map(([, name]) => name);

describe.each([
	["application", createApplicationDay],
	["event", createEventDay],
])("the team on an %s card", (_kind, day) => {
	it("lists the kontaktperson, the medhjelpere and the org-ansvarlig in that order", () => {
		expect(renderNames(day(TEAM))).toEqual([
			"Sara Kristiansen",
			"Ola Nordmann",
			"Kari Hansen",
			"Nora Berg",
		]);
		expect(renderNames(day({ ...NOBODY, orgResponsibleName: "Nora Berg" }))).toEqual(["Nora Berg"]);
	});

	it("leaves the section out when nobody is on the team", () => {
		const html = renderToStaticMarkup(
			<PlanCards days={[day(NOBODY)]} showContactDetails={false} />,
		);
		expect(html).toContain("Solvik AS");
		expect(html).not.toContain("border-t pt-2.5");
	});
});
