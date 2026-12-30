import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { buildDemandBreakdown, calculateDemandSegments, sortRowsByDemand } from "./demand-bars";

describe("calculateDemandSegments", () => {
	it("splits demand above the seats into its own part", () => {
		const { wanted, unused, over } = calculateDemandSegments(2, 2);
		expect([wanted, unused, over]).toEqual([0.5, 0, 0.5]);
	});

	it("shows unused seats when demand is below the seats", () => {
		expect(calculateDemandSegments(0.75, 1)).toEqual({ wanted: 0.75, unused: 0.25, over: 0 });
	});

	it("never cuts off the highest demand", () => {
		const { wanted, over } = calculateDemandSegments(3.2, 3.2);
		expect(wanted + over).toBeCloseTo(1);
	});
});

describe("sortRowsByDemand", () => {
	it("ranks by demand per seat and keeps unknown last", () => {
		const createDemandRow = (label: string, wanted: number, seats: number) => ({
			label,
			wanted,
			seats,
			events: 1,
		});
		const rows = [
			createDemandRow("Ukjent mat", 90, 10),
			createDemandRow("Pizza", 100, 200),
			createDemandRow("Sushi", 30, 20),
			createDemandRow("Taco", 40, 40),
		];
		expect(sortRowsByDemand(rows).map(({ label }) => label)).toEqual([
			"Sushi",
			"Taco",
			"Pizza",
			"Ukjent mat",
		]);
	});
});

describe("buildDemandBreakdown", () => {
	it("words demand as people per 10 seats", () => {
		const body = buildDemandBreakdown("k", { title: "Tittel", column: "Gruppe" }, [
			{ label: "Opptil 40 plasser", wanted: 168, seats: 100, events: 3 },
		])?.body;
		expect(renderToStaticMarkup(body)).toContain("17 per 10 plasser");
	});
});
