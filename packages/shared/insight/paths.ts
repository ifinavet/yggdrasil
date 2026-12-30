export type PathPoint = { x: number; y: number };

function roundToHundredth(value: number) {
	return Math.round(value * 100) / 100;
}

function calculateMonotoneTangents(points: readonly PathPoint[]) {
	const count = points.length;
	const widths: number[] = [];
	const slopes: number[] = [];
	for (let index = 0; index < count - 1; index++) {
		const from = points[index] as PathPoint;
		const to = points[index + 1] as PathPoint;
		const width = to.x - from.x;
		widths.push(width);
		slopes.push(width === 0 ? 0 : (to.y - from.y) / width);
	}
	const tangents = points.map((_, index) => {
		if (index === 0) return slopes[0] ?? 0;
		if (index === count - 1) return slopes[count - 2] ?? 0;
		const previousSlope = slopes[index - 1] ?? 0;
		const nextSlope = slopes[index] ?? 0;
		return previousSlope * nextSlope > 0 ? (previousSlope + nextSlope) / 2 : 0;
	});
	for (let index = 0; index < count - 1; index++) {
		const slope = slopes[index] ?? 0;
		if (slope === 0) {
			tangents[index] = 0;
			tangents[index + 1] = 0;
			continue;
		}
		const a = (tangents[index] ?? 0) / slope;
		const b = (tangents[index + 1] ?? 0) / slope;
		const total = a * a + b * b;
		if (total > 9) {
			const scale = 3 / Math.sqrt(total);
			tangents[index] = scale * a * slope;
			tangents[index + 1] = scale * b * slope;
		}
	}
	return { widths, tangents };
}

export function buildMonotonePath(points: readonly PathPoint[]) {
	const first = points[0];
	if (!first) return "";
	if (points.length === 1) return `M${roundToHundredth(first.x)},${roundToHundredth(first.y)}`;
	const { widths, tangents } = calculateMonotoneTangents(points);
	let path = `M${roundToHundredth(first.x)},${roundToHundredth(first.y)}`;
	for (let index = 0; index < points.length - 1; index++) {
		const from = points[index] as PathPoint;
		const to = points[index + 1] as PathPoint;
		const third = (widths[index] ?? 0) / 3;
		path += `C${roundToHundredth(from.x + third)},${roundToHundredth(from.y + (tangents[index] ?? 0) * third)} ${roundToHundredth(to.x - third)},${roundToHundredth(to.y - (tangents[index + 1] ?? 0) * third)} ${roundToHundredth(to.x)},${roundToHundredth(to.y)}`;
	}
	return path;
}

export function interpolateY(points: readonly PathPoint[], x: number) {
	const first = points[0];
	const last = points.at(-1);
	if (!first || !last) return null;
	if (x <= first.x) return first.y;
	if (x >= last.x) return last.y;
	for (let index = 1; index < points.length; index++) {
		const to = points[index] as PathPoint;
		if (to.x < x) continue;
		const from = points[index - 1] as PathPoint;
		const width = to.x - from.x;
		return width === 0 ? to.y : from.y + ((to.y - from.y) * (x - from.x)) / width;
	}
	return last.y;
}

export function sampleEvenPoints(
	points: readonly PathPoint[],
	from: number,
	to: number,
	steps: number,
) {
	const samples: PathPoint[] = [];
	for (let step = 0; step <= steps; step++) {
		const x = from + ((to - from) * step) / steps;
		const y = interpolateY(points, x);
		if (y !== null) samples.push({ x, y });
	}
	return samples;
}
