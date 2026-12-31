import type { Doc } from "@workspace/backend/convex/dataModel";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AssignDateDialog } from "./application/assign-date-dialog";
import type { Application, SemesterContext } from "./application/model";
import { SemesterDates } from "./settings/semester-dates";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));
vi.mock("@workspace/ui/components/dialog", () => {
	const Slot = ({ children }: { children: ReactNode }) => children;
	return {
		Dialog: Slot,
		DialogContent: Slot,
		DialogDescription: Slot,
		DialogFooter: Slot,
		DialogHeader: Slot,
		DialogTitle: Slot,
	};
});

const dates = [
	{ _id: "feb-09", date: "2027-02-09" },
	{ _id: "feb-11", date: "2027-02-11", closedLabel: "Eksamen" },
	{ _id: "mar-02", date: "2027-03-02" },
	{ _id: "mar-04", date: "2027-03-04" },
	{ _id: "mar-09", date: "2027-03-09" },
] as Doc<"semesterDates">[];

const application = {
	_id: "application",
	status: "applied",
	availableDates: ["2027-02-09"],
} as unknown as Application;

const context = {
	dates,
	companyByDate: new Map([["2027-03-09", "Fjordkraft AS"]]),
} as unknown as SemesterContext;

const renderSemesterDates = (locked: boolean) =>
	renderToStaticMarkup(<SemesterDates dates={dates} locked={locked} />);
const renderDatePicker = () =>
	renderToStaticMarkup(
		<AssignDateDialog
			open
			onOpenChange={vi.fn()}
			application={application}
			companyName="Solvik AS"
			context={context}
			requestedDates={["2027-03-02"]}
			initialDate="2027-03-04"
		/>,
	);

const listDayLabels = (html: string) =>
	[...html.matchAll(/<button[^>]*>/g)].flatMap(([tag]) => {
		const label = /aria-label="([^"]*)"/.exec(tag)?.[1];
		return label ? [`${label}${/ disabled=""/.test(tag) ? " (disabled)" : ""}`] : [];
	});

describe("semester calendars", () => {
	it.each([
		["settings", () => renderSemesterDates(false)],
		["date picker", renderDatePicker],
	])("shows every month from the first to the last date in the %s", (_name, render) => {
		const html = render();

		expect([...html.matchAll(/>(Januar|Februar|Mars|April)</g)].map(([, month]) => month)).toEqual([
			"Februar",
			"Mars",
		]);
		expect([...html.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].slice(0, 7).map(([, day]) => day)).toEqual(
			["M", "T", "O", "T", "F", "L", "S"],
		);
	});

	it("only lets the semester's dates be edited in the settings", () => {
		expect(listDayLabels(renderSemesterDates(false))).toEqual([
			"Tirsdag 9. februar, åpen",
			"Torsdag 11. februar, stengt: Eksamen",
			"Tirsdag 2. mars, åpen",
			"Torsdag 4. mars, åpen",
			"Tirsdag 9. mars, åpen",
		]);
		expect(
			listDayLabels(renderSemesterDates(true)).every((day) => day.endsWith("(disabled)")),
		).toBe(true);
	});

	it("tells what the company said about each date in the picker", () => {
		expect(listDayLabels(renderDatePicker())).toEqual([
			"Tirsdag 9. februar, krysset av av bedriften",
			"Torsdag 11. februar, stengt: Eksamen (disabled)",
			"Tirsdag 2. mars, ønsket av bedriften",
			"Torsdag 4. mars, ledig",
			"Tirsdag 9. mars, tatt: Fjordkraft AS (disabled)",
		]);
	});
});
