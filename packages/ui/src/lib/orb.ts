import { clamp } from "@workspace/shared/utils";
import {
	angleDelta,
	finalizeFrame,
	lerp,
	type ModeFrame,
	makeProj,
	radiusScale,
} from "thinking-orbs";

export type OrbActivity = "listening" | "searching" | "solving";
type Point = readonly [number, number, number];
type Turn = Readonly<{ axis: 0 | 1 | 2; from: number; direction: 1 | -1 }>;

const MORPH_SECONDS = 0.35;
const LONGEST_STEP = 0.1;
const SPIN = 0.6;
const SCAN_SPEED = 4.2;
const WAVE_SPEED = 5;
const TURN_SECONDS = 0.4;
const REST_TURNS = 3;
const TURNS: readonly Turn[] = [
	{ axis: 1, from: 0, direction: 1 },
	{ axis: 0, from: -0.5, direction: -1 },
	{ axis: 2, from: 0, direction: 1 },
	{ axis: 1, from: -1, direction: -1 },
	{ axis: 0, from: 0.5, direction: 1 },
	{ axis: 2, from: -1, direction: -1 },
];

const ease = (share: number) => 1 - (1 - clamp(share, 0, 1)) ** 3;

function getTurnShares(time: number) {
	const step = (time / TURN_SECONDS) % (2 * TURNS.length + REST_TURNS);
	return TURNS.map((_, index) => ease(step - index) - ease(step - (2 * TURNS.length - 1 - index)));
}

function rotate([x, y, z]: Point, axis: Turn["axis"], angle: number): Point {
	const cos = Math.cos(angle);
	const sin = Math.sin(angle);
	if (axis === 0) return [x, y * cos - z * sin, y * sin + z * cos];
	if (axis === 1) return [x * cos + z * sin, y, z * cos - x * sin];
	return [x * cos - y * sin, x * sin + y * cos, z];
}

function twist(point: Point, shares: readonly number[], strength: number): Point {
	const twisted = TURNS.reduce((current, { axis, from, direction }, index) => {
		const isInBand = current[axis] >= from && current[axis] < from + 0.5;
		const angle = (direction * (shares[index] ?? 0) * Math.PI) / 2;
		return isInBand ? rotate(current, axis, angle) : current;
	}, point);
	const [x, y, z] = [0, 1, 2].map((axis) =>
		lerp(point[axis] ?? 0, twisted[axis] ?? 0, strength),
	) as [number, number, number];
	const length = Math.hypot(x, y, z) || 1;
	return [x / length, y / length, z / length];
}

export function createOrb(initial: OrbActivity) {
	const strengths = { listening: 0, searching: 0, solving: 0, [initial]: 1 };
	let activity = initial;
	let lastTime: number | undefined;

	function morph(time: number) {
		const step = clamp(time - (lastTime ?? time), 0, LONGEST_STEP);
		lastTime = time;
		const share = 1 - Math.exp(-step / MORPH_SECONDS);
		for (const name of ["listening", "searching", "solving"] as const)
			strengths[name] = lerp(strengths[name], name === activity ? 1 : 0, share);
	}

	const renderFrame: ModeFrame = (size, time, options) => {
		morph(time);
		const { listening, searching, solving } = strengths;
		const { latRings = 7, lonDensity = 19, rBase = 0.9, rDepth = 2.5, rBoost = 1.5 } = options;
		const project = makeProj(time * SPIN, 0.4, size / 2, size / 2, size * 0.41);
		const scale = radiusScale(size, 0.6);
		const shares = getTurnShares(time);
		const dots = Array.from({ length: latRings + 1 }, (_, ring) => {
			const latitude = (ring / latRings - 0.5) * Math.PI;
			const wave = listening * Math.sin(time * WAVE_SPEED - ring * 1.1);
			const radius = 1 + 0.1 * wave - 0.04 * listening;
			const count = Math.max(1, Math.round(Math.cos(latitude) * lonDensity));
			return Array.from({ length: count }, (_, index) => {
				const longitude = (index / count) * 2 * Math.PI;
				const [x, y, z] = twist(
					[
						Math.cos(latitude) * Math.cos(longitude),
						Math.sin(latitude),
						Math.cos(latitude) * Math.sin(longitude),
					],
					shares,
					solving,
				);
				const [left, top, near] = project(x * radius, y * radius, z * radius);
				const depth = (near + 1) / 2;
				const distance = angleDelta(longitude, time * SCAN_SPEED);
				const scan = Math.exp(-(distance ** 2) / 0.18) * Math.max(0, near);
				return {
					x: left,
					y: top,
					z: near,
					r: (rBase + rDepth * depth + rBoost * scan * searching) * scale * (1 + 0.3 * wave),
					white: 0.62 - 0.54 * depth,
					a: 1 - 0.25 * searching * (1 - Math.min(1, scan)),
				};
			});
		}).flat();
		return finalizeFrame(dots, []);
	};

	return {
		renderFrame,
		show(next: OrbActivity) {
			activity = next;
		},
	};
}
