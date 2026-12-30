import { clamp, createSeededRandom } from "@workspace/shared/utils";
import { area, curveCardinal, line } from "d3-shape";

export const ART_WIDTH = 400;
export const ART_HEIGHT = 120;

const SHEET_COUNT = 4;
const THREAD_COUNT = 13;
const LAYER_COUNT = 6;
const POINT_GAP = 40;
const OVERHANG = 20;
const NEW_FOLDER_HUES = [105, 135, 198, 325];

const waves = {
	arch: (x: number) => 0.16 + 0.66 * Math.sin(Math.PI * x) ** 1.4,
	swell: (x: number) => 0.45 + 0.3 * Math.sin(3 * Math.PI * x - 0.9),
	rise: (x: number) => 0.12 + 0.72 * x ** 1.5 + 0.05 * Math.sin(4 * Math.PI * x),
	ripple: (x: number) => 0.5 + 0.36 * x * Math.sin(5.2 * Math.PI * x),
	bowl: (x: number) => 0.84 - 0.64 * Math.sin(Math.PI * x) ** 1.2,
	slope: (x: number) => 0.5 + 0.26 * Math.cos(1.7 * Math.PI * x + 0.4),
	peak: (x: number) => 0.16 + 0.72 * Math.exp(-(((x - 0.62) / 0.17) ** 2)),
	drift: (x: number) => 0.48 + 0.2 * Math.sin(2 * Math.PI * x + 0.6),
};

export type FolderArt = Readonly<{ hue: number; wave: keyof typeof waves }>;
export type ArtSheet = Readonly<{ layers: string[]; threads: string; edges: string }>;

const waveNames = Object.keys(waves) as FolderArt["wave"][];

function hashText(text: string) {
	let hash = 2_166_136_261;
	for (const character of text)
		hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16_777_619);
	hash = Math.imul(hash ^ (hash >>> 15), 2_246_822_507);
	return (hash ^ (hash >>> 13)) >>> 0;
}

export function createFolderArt(name: string): FolderArt {
	const hash = hashText(name);
	return {
		hue: NEW_FOLDER_HUES[hash % NEW_FOLDER_HUES.length] ?? 0,
		wave: waveNames[(hash >>> 9) % waveNames.length] ?? "drift",
	};
}

const columns = Array.from(
	{ length: (ART_WIDTH + 2 * OVERHANG) / POINT_GAP + 1 },
	(_, index) => index * POINT_GAP - OVERHANG,
);

type Height = (x: number) => number;

const drawThread = (height: Height) =>
	line<number>((x) => x, height)
		.curve(curveCardinal)
		.digits(1)(columns) ?? "";

const drawLayer = (top: Height, bottom: Height) =>
	area<number>((x) => x, top, bottom)
		.curve(curveCardinal)
		.digits(1)(columns) ?? "";

export function buildSheets(wave: FolderArt["wave"], seed: string): ArtSheet[] {
	const random = createSeededRandom(hashText(seed));
	const shift = (random() - 0.5) * 0.15;

	return Array.from({ length: SHEET_COUNT }, (_, sheet) => {
		const twistPhase = random() * 6;
		const swayPhase = random() * 6;
		const sway = 8 + random() * 8;

		const createHeight =
			(share: number): Height =>
			(x) => {
				const level = waves[wave](clamp(x / ART_WIDTH + shift, 0, 1));
				const middle = 97 - 74 * level + (sheet - 1.5) * 9;
				const twist = Math.cos(x / (118 + sheet * 16) + twistPhase);
				return (
					middle +
					sway * Math.sin(x / 82 + swayPhase) +
					(share - 0.5) * (92 - sheet * 10) * twist +
					9 * Math.sin(share * 3 + x / 60 + twistPhase)
				);
			};

		const bottom = createHeight(1);
		const threads = Array.from({ length: THREAD_COUNT }, (_, thread) =>
			drawThread(createHeight(thread / (THREAD_COUNT - 1))),
		);
		return {
			layers: Array.from({ length: LAYER_COUNT }, (_, layer) =>
				drawLayer(createHeight(layer / LAYER_COUNT), bottom),
			),
			threads: threads.slice(1, -1).join(""),
			edges: `${threads.at(0)}${threads.at(-1)}`,
		};
	});
}
