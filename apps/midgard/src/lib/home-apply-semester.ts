import { pickDefaultSemester, type SemesterRef } from "@workspace/shared/time";

export function findHomeSemester<T extends SemesterRef & { applicationDeadline: string }>(
	today: string,
	open: readonly T[],
): T | null {
	const semester = pickDefaultSemester(today, open);
	if (!semester || semester.applicationDeadline < today) return null;
	return semester;
}
