import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { demandBreakdown, demandSegments, mostWantedFirst } from "./demand-bars";

describe("demandSegments", () => {
	it("splits demand above the seats into its own part", () => {
		const { wanted, unused, over } = demandSegments(2, 2);
		expect([wanted, unused, over]).toEqual([0.5, 0, 0.5]);
	});

	it("shows unused seats when demand is below the seats", () => {
		expect(demandSegments(0.75, 1)).toEqual({ wanted: 0.75, unused: 0.25, over: 0 });
	});

	it("never cuts off the highest demand", () => {
		const { wanted, over } = demandSegments(3.2, 3.2);
		expect(wanted + over).toBeCloseTo(1);
	});
});

describe("mostWantedFirst", () => {
	it("ranks by demand per seat and keeps unknown last", () => {
		const row = (label: string, wanted: number, seats: number) => ({
			label,
			wanted,
			seats,
			events: 1,
		});
		const rows = [
			row("Ukjent mat", 90, 10),
			row("Pizza", 100, 200),
			row("Sushi", 30, 20),
			row("Taco", 40, 40),
		];
		expect(mostWantedFirst(rows).map(({ label }) => label)).toEqual([
			"Sushi",
			"Taco",
			"Pizza",
			"Ukjent mat",
		]);
	});
});

describe("demandBreakdown", () => {
	it("words demand as people per 10 seats", () => {
		const body = demandBreakdown("k", { title: "Tittel", column: "Gruppe" }, [
			{ label: "Opptil 40 plasser", wanted: 168, seats: 100, events: 3 },
		])?.body;
		expect(renderToStaticMarkup(body)).toContain("17 per 10 plasser");
	});
});
