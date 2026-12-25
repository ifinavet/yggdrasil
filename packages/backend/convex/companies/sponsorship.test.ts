import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Id } from "../_generated/dataModel";
import {
	confirmSponsorPeriod,
	endSponsorPeriod,
	sponsorStatus,
	startSponsorPeriod,
} from "./sponsorship";

const NOW = Date.parse("2027-01-02T00:00:00Z");
const confirmation = {
	basis: "Avtale signert 01.01.2027",
	confirmedBy: "admin" as Id<"users">,
	confirmedAt: NOW,
};

describe("sponsor exemption", () => {
	beforeEach(() => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(NOW);
	});
	afterEach(() => {
		vi.useRealTimers();
	});

	it.each([
		{ eventStart: 99, status: "billable" },
		{ eventStart: 100, status: "exempt" },
		{ eventStart: 199, status: "exempt" },
		{ eventStart: 200, status: "billable" },
		{ eventStart: 299, status: "billable" },
		{ eventStart: 300, status: "exempt" },
	])("$eventStart is $status", ({ eventStart, status }) => {
		const sponsorPeriods = [{ from: 100, until: 200 }, { from: 300 }];
		expect(sponsorStatus({ mainSponsor: true, sponsorPeriods }, eventStart)).toBe(status);
	});

	it("holds events before the known start of a sponsor without a confirmed one", () => {
		const legacy = { mainSponsor: true };
		expect(sponsorStatus(legacy, NOW)).toBe("exempt");
		expect(sponsorStatus(legacy, NOW - 1)).toBe("reconcile");
		expect(sponsorStatus({ mainSponsor: false }, NOW)).toBe("billable");

		const { sponsorPeriods } = startSponsorPeriod(legacy, NOW);
		expect(sponsorPeriods).toEqual([{ from: NOW, startUnknown: true }]);
		vi.setSystemTime(NOW + 1000);
		const saved = { mainSponsor: true, sponsorPeriods };
		expect(sponsorStatus(saved, NOW)).toBe("exempt");
		expect(sponsorStatus(saved, NOW - 1)).toBe("reconcile");

		const removed = { mainSponsor: false, sponsorPeriods: endSponsorPeriod(legacy, NOW) };
		expect(sponsorStatus(removed, NOW)).toBe("billable");
		expect(sponsorStatus(removed, NOW - 1)).toBe("reconcile");
	});

	it("settles both sides of a confirmed start and confirms it only once", () => {
		const legacy = { mainSponsor: true };
		expect(confirmSponsorPeriod(legacy, NOW + 1, confirmation)).toBeNull();
		const sponsorPeriods = confirmSponsorPeriod(legacy, NOW - 100, confirmation) ?? undefined;
		expect(sponsorPeriods).toEqual([{ from: NOW - 100, confirmation }]);
		const confirmed = { mainSponsor: true, sponsorPeriods };
		expect(sponsorStatus(confirmed, NOW - 100)).toBe("exempt");
		expect(sponsorStatus(confirmed, NOW - 101)).toBe("billable");
		expect(confirmSponsorPeriod(confirmed, NOW - 200, confirmation)).toBeNull();
	});

	it("confirms an ended period without touching a later one", () => {
		const company = {
			mainSponsor: true,
			sponsorPeriods: [{ from: 200, until: 200, startUnknown: true }, { from: 300 }],
		};
		expect(confirmSponsorPeriod(company, 100, confirmation)).toEqual([
			{ from: 100, until: 200, confirmation },
			{ from: 300 },
		]);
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
