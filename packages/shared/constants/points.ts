export const POINT_LIMIT = 3;

export const POINT_REMOVAL_REASONS = [
	"removed_by_admin",
	"attendance_corrected",
	"expired",
] as const;

export type PointRemovalReason = (typeof POINT_REMOVAL_REASONS)[number];

export function totalPoints(points: readonly { severity: number }[]) {
	return points.reduce((sum, { severity }) => sum + severity, 0);
}
