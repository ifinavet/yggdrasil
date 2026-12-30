import { describe, expect, it } from "vitest";
import { formatCountdownLabel, formatSpotsLabel } from "./event-availability";

describe("formatSpotsLabel", () => {
	it("shows the remaining spots", () => {
		expect(formatSpotsLabel(28)).toBe("28 plasser igjen");
		expect(formatSpotsLabel(0)).toBe("0 plasser igjen");
	});

	it("uses singular for one spot", () => {
		expect(formatSpotsLabel(1)).toBe("1 plass igjen");
	});
});

describe("formatCountdownLabel", () => {
	const now = Date.UTC(2026, 9, 4, 12, 0);
	const hour = 60 * 60 * 1000;

	it("counts days ahead", () => {
		expect(formatCountdownLabel(now + 3 * 24 * hour, now)).toBe("om 3 dager");
	});

	it("counts hours on the day", () => {
		expect(formatCountdownLabel(now + 5 * hour, now)).toBe("om 5 timer");
	});

	it("is empty once the event has started", () => {
		expect(formatCountdownLabel(now, now)).toBeNull();
		expect(formatCountdownLabel(now - hour, now)).toBeNull();
	});
});
