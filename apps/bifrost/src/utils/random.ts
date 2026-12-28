export function randomIndexBelow(count: number): number {
	const drawnValues = new Uint32Array(1);
	crypto.getRandomValues(drawnValues);
	return (drawnValues[0] ?? 0) % count;
}
