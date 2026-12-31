import type { api } from "@workspace/backend/convex/api";
import { sampleEvenPoints } from "@workspace/shared/insight";
import type { FunctionReturnType } from "convex/server";

export type SignupCurveData = NonNullable<
	FunctionReturnType<typeof api.engagement.queries.paceCurve>
>;

export const SIGNUP_CURVE_STEPS = 48;

export function sampleSignupPoints({
	points,
	progress,
	registered,
}: Pick<SignupCurveData, "points" | "progress" | "registered">) {
	const actualPoints = points.flatMap((point) =>
		point.actual !== null && point.progress < progress
			? [{ x: point.progress, y: point.actual }]
			: [],
	);
	return sampleEvenPoints(
		[...actualPoints, { x: progress, y: registered }],
		0,
		progress,
		SIGNUP_CURVE_STEPS,
	);
}
