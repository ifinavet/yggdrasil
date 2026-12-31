import { pickDefaultSemester, type SemesterRef } from "@workspace/shared/time";

export function findHomeSemester<T extends SemesterRef & { applicationDeadline: string }>(
	today: string,
	openSemesters: readonly T[],
): T | null {
	const semester = pickDefaultSemester(today, openSemesters);
	if (!semester || semester.applicationDeadline < today) return null;
	return semester;
}
