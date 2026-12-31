import { DAY_MS, HOUR_MS, MINUTE_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import {
	ALERT_ACTIVITY,
	alignCurve,
	buildActivityBuckets,
	buildDemandCurve,
	calculateActivityWindowMs,
	calculateMedianCurve,
	calculateSeatDelta,
	classifyEngagement,
	computeProgress,
	filterRecentUnregistrations,
	interpolateCurve,
	isWave,
	type LogEntry,
	PACE_GRID,
	projectFill,
} from "./metrics";

const OPENS = Date.UTC(2026, 8, 1, 10);
const START = OPENS + 10 * DAY_MS;
const TIMELINE = { registrationOpens: OPENS, eventStart: START };

function buildLinearCurve(finalFill: number) {
	return PACE_GRID.map((progress) => finalFill * progress);
}

describe("computeProgress", () => {
	it("clamps progress to the registration window", () => {
		expect(computeProgress(TIMELINE, OPENS - DAY_MS)).toBe(0);
		expect(computeProgress(TIMELINE, OPENS + 5 * DAY_MS)).toBe(0.5);
		expect(computeProgress(TIMELINE, START + DAY_MS)).toBe(1);
	});

	it("treats an empty window as finished", () => {
		expect(computeProgress({ registrationOpens: START, eventStart: START }, OPENS)).toBe(1);
	});
});

describe("buildDemandCurve", () => {
	const calculateProgressTime = (progress: number) => OPENS + (START - OPENS) * progress;

	it("replays the students signed up at each grid point, beyond the limit", () => {
		const log: LogEntry[] = [
			{ change: "registered", at: OPENS },
			{ change: "registered", at: calculateProgressTime(0.1) },
			{ change: "registered", at: calculateProgressTime(0.2) },
			{ change: "registered", at: START + DAY_MS },
		];
		const curve = buildDemandCurve(TIMELINE, 2, log);
		expect(curve).toHaveLength(PACE_GRID.length);
		expect(curve[0]).toBe(0.5);
		expect(curve[PACE_GRID.indexOf(0.1)]).toBe(1);
		expect(curve.at(-1)).toBe(1.5);
	});

	it("counts the waitlist and ignores moves between the waitlist and a seat", () => {
		const log: LogEntry[] = [
			{ change: "registered", at: OPENS },
			{ change: "registered", at: OPENS + 1 },
			{ change: "waitlisted", at: OPENS + 2 },
			{ change: "unregistered", fromStatus: "registered", at: calculateProgressTime(0.5) },
			{ change: "offered", at: calculateProgressTime(0.5) },
			{ change: "accepted", at: calculateProgressTime(0.6) },
		];
		const curve = buildDemandCurve(TIMELINE, 2, log);
		expect(curve[PACE_GRID.indexOf(0.0001)]).toBe(1.5);
		expect(curve[PACE_GRID.indexOf(0.5)]).toBe(1);
		expect(curve[PACE_GRID.indexOf(0.6)]).toBe(1);
	});

	it("resolves the first minutes of registration", () => {
		const log: LogEntry[] = [{ change: "registered", at: calculateProgressTime(0.0003) }];
		const curve = buildDemandCurve(TIMELINE, 1, log);
		expect(curve[PACE_GRID.indexOf(0.0002)]).toBe(0);
		expect(curve[PACE_GRID.indexOf(0.0005)]).toBe(1);
	});

	it("never drops below zero", () => {
		const log: LogEntry[] = [{ change: "cleared", fromStatus: "registered", at: OPENS }];
		expect(buildDemandCurve(TIMELINE, 2, log)[0]).toBe(0);
	});
});

describe("calculateMedianCurve", () => {
	it("returns null without curves", () => {
		expect(calculateMedianCurve([])).toBeNull();
	});

	it("takes the middle value for an odd count", () => {
		const median = calculateMedianCurve([
			buildLinearCurve(0.2),
			buildLinearCurve(0.9),
			buildLinearCurve(0.5),
		]);
		expect(median?.at(-1)).toBe(0.5);
	});

	it("averages the two middle values for an even count and fills gaps with zero", () => {
		const median = calculateMedianCurve([buildLinearCurve(0.4), buildLinearCurve(0.8), []]);
		expect(median?.at(-1)).toBeCloseTo(0.4);
		const even = calculateMedianCurve([buildLinearCurve(0.4), buildLinearCurve(0.8)]);
		expect(even?.at(-1)).toBeCloseTo(0.6);
	});
});

describe("interpolateCurve", () => {
	it("interpolates between steps and holds the last step", () => {
		const curve = buildLinearCurve(1);
		expect(interpolateCurve(curve, 0.525)).toBeCloseTo(0.525);
		expect(interpolateCurve(curve, 1)).toBe(1);
		expect(interpolateCurve(curve, 2)).toBe(1);
	});

	it("keeps each curve's values apart when lookups interleave", () => {
		const full = buildLinearCurve(1);
		const half = buildLinearCurve(0.5);
		expect(interpolateCurve(full, 0.5)).toBeCloseTo(0.5);
		expect(interpolateCurve(half, 0.5)).toBeCloseTo(0.25);
		expect(interpolateCurve(full, 0.25)).toBeCloseTo(0.25);
		expect(interpolateCurve([...half], 1)).toBeCloseTo(0.5);
	});

	it("interpolates on the dense early grid", () => {
		const curve = PACE_GRID.map((progress) => (progress >= 0.0002 ? 1 : 0));
		expect(interpolateCurve(curve, 0)).toBe(0);
		expect(interpolateCurve(curve, 0.00015)).toBeCloseTo(0.5);
		expect(interpolateCurve(curve, 0.0002)).toBe(1);
	});
});

describe("projectFill", () => {
	it("returns the current fill before registration opens", () => {
		expect(projectFill(0.3, 0, buildLinearCurve(1))).toBe(0.3);
	});

	it("does not invent growth without a baseline", () => {
		expect(projectFill(0.2, 0.5, null)).toBe(0.2);
		expect(projectFill(0.8, 0.5, null)).toBe(0.8);
	});

	it("adds the growth the baseline still has ahead", () => {
		expect(projectFill(0.2, 0.5, buildLinearCurve(0.8))).toBeCloseTo(0.6);
	});

	it("stays stable when the baseline has barely started", () => {
		expect(projectFill(0.05, 0.0001, buildLinearCurve(0.5))).toBeCloseTo(0.55 - 0.00005);
	});

	it("allows historical decline while clamping to zero and capacity", () => {
		const shrinking = PACE_GRID.map((progress) => 0.8 - 0.2 * progress);
		expect(projectFill(0.3, 0.5, shrinking)).toBeCloseTo(0.2);
		expect(projectFill(0.05, 0.5, shrinking)).toBe(0);
		expect(projectFill(0.1, 0.5, buildLinearCurve(0))).toBe(0.1);
		expect(projectFill(0.9, 0.5, buildLinearCurve(1))).toBe(1);
	});
});

describe("calculateSeatDelta", () => {
	it("adds taken seats and subtracts only released registered seats", () => {
		expect(
			calculateSeatDelta([
				{ change: "registered", at: 1 },
				{ change: "accepted", at: 2 },
				{ change: "unregistered", fromStatus: "registered", at: 3 },
				{ change: "cleared", fromStatus: "registered", at: 4 },
				{ change: "unregistered", fromStatus: "waitlist", at: 5 },
				{ change: "waitlisted", at: 6 },
			]),
		).toBe(0);
	});
});

describe("filterRecentUnregistrations", () => {
	it("keeps unregistrations inside the wave window", () => {
		const now = OPENS + DAY_MS;
		const recent = filterRecentUnregistrations(
			[
				{ change: "unregistered", at: now - HOUR_MS },
				{ change: "unregistered", at: now - 30 * MINUTE_MS },
				{ change: "registered", at: now - MINUTE_MS },
				{ change: "unregistered", at: now + MINUTE_MS },
			],
			now,
		);
		expect(recent.map(({ at }) => at)).toEqual([now - 30 * MINUTE_MS]);
	});
});

describe("isWave", () => {
	it("needs both enough unregistrations and a large enough share", () => {
		expect(isWave(5, 45)).toBe(true);
		expect(isWave(4, 10)).toBe(false);
		expect(isWave(5, 46)).toBe(false);
	});
});

describe("classify", () => {
	const base = {
		timeline: TIMELINE,
		limit: 10,
		registered: 0,
		filledAt: null as number | null,
		unregistrations: 0,
	};

	it("reports events that have not opened", () => {
		expect(classifyEngagement({ ...base, now: OPENS - 1 })).toEqual({
			kind: "notOpen",
			opensAt: OPENS,
		});
	});

	it("prefers a wave over every other status", () => {
		expect(classifyEngagement({ ...base, now: OPENS + DAY_MS, unregistrations: 5 })).toEqual({
			kind: "wave",
			count: 5,
		});
	});

	it("reports how fast a full event filled", () => {
		const full = { ...base, now: OPENS + DAY_MS, registered: 10 };
		expect(classifyEngagement({ ...full, filledAt: OPENS + 9 * MINUTE_MS })).toEqual({
			kind: "full",
			minutesToFull: 9,
		});
		expect(classifyEngagement({ ...full, filledAt: OPENS })).toEqual({
			kind: "full",
			minutesToFull: 1,
		});
	});

	it("flags no registrations only after a day", () => {
		expect(classifyEngagement({ ...base, now: OPENS + DAY_MS })).toEqual({
			kind: "noRegistrations",
		});
		expect(classifyEngagement({ ...base, now: OPENS + HOUR_MS })).toEqual({ kind: "open" });
	});

	it("leaves an open event with registrations unflagged however slow it fills", () => {
		expect(classifyEngagement({ ...base, now: START - DAY_MS, registered: 2 })).toEqual({
			kind: "open",
		});
	});
});

describe("buildActivityBuckets", () => {
	it("spans the rule window", () => {
		expect(calculateActivityWindowMs("unregisterWave")).toBe(2 * HOUR_MS);
		expect(calculateActivityWindowMs("noRegistrations")).toBe(14 * DAY_MS);
	});

	it("counts the rule's change per bucket up to now", () => {
		const now = OPENS + 30 * DAY_MS;
		const from = now - calculateActivityWindowMs("unregisterWave");
		const buckets = buildActivityBuckets(
			[
				{ change: "unregistered", at: from + MINUTE_MS },
				{ change: "unregistered", at: from + 2 * MINUTE_MS },
				{ change: "registered", at: from + 3 * MINUTE_MS },
				{ change: "unregistered", at: now - MINUTE_MS },
				{ change: "unregistered", at: now + MINUTE_MS },
				{ change: "unregistered", at: from - MINUTE_MS },
			],
			"unregisterWave",
			OPENS,
			now,
		);
		expect(buckets).toHaveLength(ALERT_ACTIVITY.unregisterWave.buckets);
		expect(buckets[0]).toEqual({ start: from, count: 2 });
		expect(buckets.at(-1)?.count).toBe(1);
		expect(buckets.reduce((sum, { count }) => sum + count, 0)).toBe(3);
	});

	it("starts at registration opening when it is inside the window", () => {
		const buckets = buildActivityBuckets(
			[{ change: "registered", at: OPENS + DAY_MS + HOUR_MS }],
			"noRegistrations",
			OPENS,
			OPENS + 2 * DAY_MS + HOUR_MS,
		);
		expect(buckets.map(({ count }) => count)).toEqual([0, 1, 0]);
		expect(buckets[0]?.start).toBe(OPENS);
	});

	it("returns one bucket when registration opens right now", () => {
		expect(buildActivityBuckets([], "noRegistrations", OPENS, OPENS)).toEqual([
			{ start: OPENS, count: 0 },
		]);
	});
});

describe("historical forecast shape", () => {
	it("rises, drops after a reminder, and recovers from the current count", () => {
		const curve = PACE_GRID.map((p) => (p < 0.7 ? 0.4 + p / 2 : p < 0.85 ? 0.35 : 0.5));
		expect(projectFill(0.6, 0.5, curve, 0.6)).toBeCloseTo(0.65);
		expect(projectFill(0.6, 0.5, curve, 0.75)).toBeCloseTo(0.3);
		expect(projectFill(0.6, 0.5, curve, 1)).toBeCloseTo(0.45);
	});
	it("aligns the two-day reminder across different registration windows", () => {
		const source = { registrationOpens: 0, eventStart: 10 * DAY_MS, remindersEnabled: true };
		const target = { registrationOpens: 0, eventStart: 20 * DAY_MS, remindersEnabled: true };
		const curve = PACE_GRID.map((p) => (p <= 0.8 ? 0.9 : 0.4));
		const aligned = alignCurve(curve, source, target);
		expect(interpolateCurve(aligned, 0.9)).toBeCloseTo(0.9);
		expect(interpolateCurve(aligned, 0.92)).toBeCloseTo(0.4);
	});
	it("uses actual reminder timestamps when recorded", () => {
		const source = {
			...TIMELINE,
			remindersEnabled: true,
			reminderTimes: { twoDays: OPENS + 9 * DAY_MS },
		};
		const target = { ...TIMELINE, remindersEnabled: true };
		const curve = PACE_GRID.map((p) => (p <= 0.9 ? 0.9 : 0.4));
		const aligned = alignCurve(curve, source, target);
		expect(interpolateCurve(aligned, 0.8)).toBeCloseTo(0.9);
		expect(interpolateCurve(aligned, 0.85)).toBeCloseTo(0.4);
	});
});
