import { ConvexError } from "convex/values";
import { isLocalDevelopment } from "../auth/local";

export function createSeededRandom(seed: number) {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) % 2 ** 32;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
}

export function buildLogoSvg(name: string, hue: number) {
	const initials = name
		.split(" ")
		.map((word) => word[0])
		.join("")
		.slice(0, 2);
	return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120"><rect width="240" height="120" rx="16" fill="hsl(${hue} 55% 42%)"/><text x="120" y="76" font-family="sans-serif" font-size="48" font-weight="700" fill="white" text-anchor="middle">${initials}</text></svg>`;
}

export function requireLocalDeployment() {
	if (!isLocalDevelopment()) throw new ConvexError("Lokale testdata kan bare lages lokalt.");
}

export function createRandomTools(next: () => number) {
	return {
		next,
		between: ({ min, max }: { min: number; max: number }) =>
			min + Math.floor(next() * (max - min + 1)),
		pick: <T>(items: readonly T[]) => items[Math.floor(next() * items.length)] as T,
	};
}
