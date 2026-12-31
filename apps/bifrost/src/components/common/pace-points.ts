import type { api } from "@workspace/backend/convex/api";
import { sampleEvenPoints } from "@workspace/shared/insight";
import type { FunctionReturnType } from "convex/server";

export type PaceData = NonNullable<FunctionReturnType<typeof api.engagement.queries.paceCurve>>;

export const PACE_STEPS = 48;

export function samplePacePoints({
	points,
	progress,
	registered,
}: Pick<PaceData, "points" | "progress" | "registered">) {
	const observed = points.flatMap((point) =>
		point.actual !== null && point.progress < progress
			? [{ x: point.progress, y: point.actual }]
			: [],
	);
	return sampleEvenPoints([...observed, { x: progress, y: registered }], 0, progress, PACE_STEPS);
}
