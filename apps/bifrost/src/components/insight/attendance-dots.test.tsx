import type { AttendanceRow } from "@workspace/shared/insight";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
	buildDotBreakdown,
	calculateDotStep,
	countDots,
	sortRowsByMissed,
} from "./attendance-dots";

function createAttendanceRow(overrides: Partial<AttendanceRow> = {}): AttendanceRow {
	return { label: "2 til 6 dager før", seats: 41, attended: 31, events: 3, ...overrides };
}

const title = { title: "Tittel", column: "Gruppe" };

describe("calculateDotStep", () => {
	it.each([
		[1, 1],
		[150, 1],
		[151, 2],
		[300, 2],
		[750, 5],
		[751, 10],
		[4200, 50],
	])("lets %i registrations fit with %i per dot", (biggest, step) => {
		expect(calculateDotStep(biggest, 150)).toBe(step);
	});
});

describe("countDots", () => {
	it("draws one dot per registration at step 1", () => {
		expect(countDots(createAttendanceRow(), 1)).toEqual({ missed: 10, attended: 31, cancelled: 0 });
	});

	it("keeps cancelled apart from missed", () => {
		expect(countDots(createAttendanceRow({ seats: 20, attended: 12, cancelled: 5 }), 1)).toEqual({
			missed: 3,
			attended: 12,
			cancelled: 5,
		});
	});

	it("never draws more dots than the total when shares round up", () => {
		expect(countDots(createAttendanceRow({ seats: 10, attended: 0, cancelled: 5 }), 10)).toEqual({
			missed: 1,
			attended: 0,
			cancelled: 0,
		});
	});

	it("still draws a dot for a group smaller than the step", () => {
		expect(countDots(createAttendanceRow({ seats: 3, attended: 3 }), 10)).toEqual({
			missed: 0,
			attended: 1,
			cancelled: 0,
		});
	});
});

describe("countDots rounding", () => {
	it.each([
		["nobody came", { seats: 3, attended: 0 }, { missed: 1, attended: 0, cancelled: 0 }],
		["everybody came", { seats: 26, attended: 26 }, { missed: 0, attended: 3, cancelled: 0 }],
		["one of three came", { seats: 3, attended: 1 }, { missed: 1, attended: 0, cancelled: 0 }],
		[
			"everybody cancelled",
			{ seats: 4, attended: 0, cancelled: 4 },
			{ missed: 0, attended: 0, cancelled: 1 },
		],
		[
			"nobody came to a big group",
			{ seats: 26, attended: 0, cancelled: 13 },
			{ missed: 2, attended: 0, cancelled: 1 },
		],
		["empty group", { seats: 0, attended: 0 }, { missed: 0, attended: 0, cancelled: 0 }],
	])("%s", (_name, group, dots) => {
		expect(countDots(createAttendanceRow(group), 10)).toEqual(dots);
	});
});

describe("sortRowsByMissed", () => {
	const rows = [
		createAttendanceRow({ label: "Ukjent mat", seats: 10, attended: 0 }),
		createAttendanceRow({ label: "Taco", seats: 100, attended: 90 }),
		createAttendanceRow({ label: "Pizza", seats: 10, attended: 8 }),
	];

	it("ranks by share that did not come and keeps unknown last", () => {
		expect(sortRowsByMissed(rows).map(({ label }) => label)).toEqual([
			"Pizza",
			"Taco",
			"Ukjent mat",
		]);
	});

	it("lets the caller decide which rows go last", () => {
		const labels = sortRowsByMissed(rows, ({ seats }) => seats < 20).map(({ label }) => label);
		expect(labels).toEqual(["Taco", "Ukjent mat", "Pizza"]);
	});
});

describe("buildDotBreakdown", () => {
	it("shows the share that did not come and how many had registered", () => {
		const html = renderToStaticMarkup(buildDotBreakdown("k", title, [createAttendanceRow()])?.body);
		expect(html).toMatch(/24\s%/);
		expect(html).toContain("41 påmeldte");
	});

	it("explains the scale only when a dot is more than one registration", () => {
		const listLegendNames = (seats: number) =>
			buildDotBreakdown("k", title, [createAttendanceRow({ seats, attended: seats })])?.legend?.map(
				({ name }) => name,
			);
		expect(listLegendNames(41)).toEqual(["Kom ikke", "Kom"]);
		expect(listLegendNames(1500)).toEqual(["Kom ikke", "Kom", "Én prikk er 10 påmeldte"]);
	});

	it("hides an empty panel unless its filter emptied it", () => {
		expect(buildDotBreakdown("k", title, [])).toBeNull();
		const filtered = buildDotBreakdown("k", title, [], {
			controls: "filter",
			alwaysShowControls: true,
		});
		expect(renderToStaticMarkup(filtered?.body)).toContain("Ingen arrangementer for valget");
	});
});
