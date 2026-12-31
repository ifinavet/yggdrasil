import { type CalendarSemester, formatSemesterCode, getEventSemesterRange } from "../time";
import { getInsightSemester } from "./semesters";

export type PrikkRow = { userId: string; at: number; severity: number };

export type SemesterPrikker = {
	code: string;
	prikker: number;
	studentsWithPrikk: number;
};

export function isPrikkSemesterMeasured(semester: CalendarSemester, measuredFrom: number) {
	return getEventSemesterRange(semester.semester, semester.year).start >= measuredFrom;
}

export function countSemesterPrikker(
	rows: readonly PrikkRow[],
	getRegistrants: (code: string) => ReadonlySet<string> | undefined,
) {
	const semesterTotals = new Map<string, { prikker: number; users: Set<string> }>();
	for (const row of rows) {
		const semester = getInsightSemester(row.at);
		if (!semester) continue;
		const code = formatSemesterCode(semester);
		const entry = semesterTotals.get(code) ?? { prikker: 0, users: new Set<string>() };
		entry.prikker += row.severity;
		const registrants = getRegistrants(code);
		if (registrants?.has(row.userId)) entry.users.add(row.userId);
		semesterTotals.set(code, entry);
	}
	return new Map<string, SemesterPrikker>(
		[...semesterTotals].map(([code, entry]) => [
			code,
			{ code, prikker: entry.prikker, studentsWithPrikk: entry.users.size },
		]),
	);
}

export function countRepeatPrikk(
	rows: readonly PrikkRow[],
	semester: CalendarSemester,
	registrants: ReadonlySet<string>,
) {
	const { start, end } = getEventSemesterRange(semester.semester, semester.year);
	const semesterUserIds = new Set<string>();
	const earlier = new Set<string>();
	for (const row of rows) {
		if (!registrants.has(row.userId)) continue;
		if (row.at < start) earlier.add(row.userId);
		else if (row.at < end) semesterUserIds.add(row.userId);
	}
	const repeatCount = [...semesterUserIds].filter((userId) => earlier.has(userId)).length;
	return { withEarlier: repeatCount, first: semesterUserIds.size - repeatCount };
}
