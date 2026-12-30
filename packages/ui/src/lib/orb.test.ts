import type { Dot } from "thinking-orbs/engine";
import { describe, expect, it } from "vitest";
import { createOrb, type OrbActivity } from "./orb";

const FRAME = 1 / 60;
const SIZE = 32;

function play(orb: ReturnType<typeof createOrb>, from: number, frames: number) {
	return Array.from(
		{ length: frames },
		(_, index) => orb.renderFrame(SIZE, from + index * FRAME, {}).dots,
	);
}

function getLongestJump(before: readonly Dot[], after: readonly Dot[]) {
	return Math.max(
		...after.map(({ x, y, z }) =>
			Math.min(...before.map((dot) => Math.hypot(dot.x - x, dot.y - y, (dot.z - z) * SIZE * 0.4))),
		),
	);
}

describe("createOrb", () => {
	it.each<[OrbActivity, OrbActivity]>([
		["listening", "searching"],
		["searching", "solving"],
		["solving", "listening"],
	])("glides from %s to %s without a jump", (first, second) => {
		const orb = createOrb(first);
		const initialFrames = play(orb, 2, 30);
		orb.show(second);
		const frames = [...initialFrames, ...play(orb, 2 + 30 * FRAME, 120)];
		const jumps = frames.slice(1).map((dots, index) => getLongestJump(frames[index] ?? [], dots));
		expect(new Set(frames.map((dots) => dots.length)).size).toBe(1);
		expect(Math.max(...jumps)).toBeLessThan(SIZE / 10);
	});

	it("ends up as the activity it was asked to show", () => {
		const orb = createOrb("listening");
		play(orb, 0, 2);
		orb.show("solving");
		const shown = play(orb, 2 * FRAME, 600).at(-1) ?? [];
		const [expected = []] = play(createOrb("solving"), 601 * FRAME, 1);
		expect(shown).toHaveLength(expected.length);
		expect(getLongestJump(expected, shown)).toBeLessThan(0.01);
	});
});
