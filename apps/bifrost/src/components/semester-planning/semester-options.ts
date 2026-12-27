import type { Doc } from "@workspace/backend/convex/dataModel";
import { compareSemesters, isSameSemester, type SemesterRef } from "@workspace/shared/time";

export type SemesterOption = SemesterRef & { key: string; semester?: Doc<"semesters"> };

export function semesterOptions(
	semesters: readonly Doc<"semesters">[],
	past: readonly SemesterRef[],
): SemesterOption[] {
	const planned = semesters.map((semester) => ({
		year: semester.year,
		term: semester.term,
		key: semester._id,
		semester,
	}));
	const unplanned = past
		.filter((ref) => !semesters.some((semester) => isSameSemester(semester, ref)))
		.map((ref) => ({ ...ref, key: `${ref.year}-${ref.term}` }));
	return [...planned, ...unplanned].sort((a, b) => compareSemesters(b, a));
}
