export function pickRandomIndex(count: number): number {
	const drawnValues = new Uint32Array(1);
	crypto.getRandomValues(drawnValues);
	return (drawnValues[0] ?? 0) % count;
}

export function createSeededRandom(seed: number) {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) % 2 ** 32;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
}
