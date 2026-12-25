import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endSponsorPeriod, isSponsorExempt, startSponsorPeriod } from "./sponsorship";

const NOW = Date.parse("2027-01-02T00:00:00Z");

describe("sponsor exemption", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(NOW);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		{ eventStart: 99, exempt: false },
		{ eventStart: 100, exempt: true },
		{ eventStart: 199, exempt: true },
		{ eventStart: 200, exempt: false },
		{ eventStart: 299, exempt: false },
		{ eventStart: 300, exempt: true },
	])("$eventStart is exempt: $exempt", ({ eventStart, exempt }) => {
		const sponsorPeriods = [{ from: 100, until: 200 }, { from: 300 }];
		expect(isSponsorExempt({ mainSponsor: true, sponsorPeriods }, eventStart)).toBe(exempt);
	});

	it("covers only upcoming events for a sponsor without a recorded period", () => {
		expect(isSponsorExempt({ mainSponsor: true }, NOW)).toBe(true);
		expect(isSponsorExempt({ mainSponsor: true }, NOW - 1)).toBe(false);
		expect(isSponsorExempt({ mainSponsor: false }, NOW)).toBe(false);
	});

	it("keeps an open period and starts a new one after it has ended", () => {
		const first = startSponsorPeriod({ mainSponsor: false }, 100);
		expect(first).toEqual({ from: 100, sponsorPeriods: [{ from: 100 }] });
		expect(startSponsorPeriod({ mainSponsor: true, ...first }, 150)).toEqual(first);

		const ended = endSponsorPeriod({ mainSponsor: true, ...first }, 200);
		expect(ended).toEqual([{ from: 100, until: 200 }]);
		const again = startSponsorPeriod({ mainSponsor: false, sponsorPeriods: ended }, 300);
		expect(again).toEqual({
			from: 300,
			sponsorPeriods: [{ from: 100, until: 200 }, { from: 300 }],
		});
		expect(endSponsorPeriod({ mainSponsor: true, ...again }, 400)).toEqual([
			{ from: 100, until: 200 },
			{ from: 300, until: 400 },
		]);
	});
});
