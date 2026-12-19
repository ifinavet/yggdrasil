export const POINT_LIMIT = 3;

export const POINT_REMOVAL_REASONS = [
	"removed_by_admin",
	"attendance_corrected",
	"expired",
] as const;

export type PointRemovalReason = (typeof POINT_REMOVAL_REASONS)[number];

export function isRevokedPoint(point: { removalReason?: PointRemovalReason }) {
	return (
		point.removalReason === "removed_by_admin" || point.removalReason === "attendance_corrected"
	);
}

export function totalPoints(points: readonly { severity: number }[]) {
	return points.reduce((sum, { severity }) => sum + severity, 0);
}
