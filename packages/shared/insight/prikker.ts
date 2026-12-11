import { eventSemesterRange } from "../time";
import { type InsightSemester, insightSemesterOf, semesterCode } from "./semesters";

export type PrikkRow = { userId: string; at: number; severity: number };

export type SemesterPrikker = {
	code: string;
	prikker: number;
	studentsWithPrikk: number;
};

export function isActivePrikk(point: object) {
	return Reflect.get(point, "removedAt") == null;
}

export function prikkerMeasuredFrom(now: number, lifetimeMs: number, floor: number) {
	return Math.max(floor, now - lifetimeMs);
}

export function isPrikkSemesterMeasured(semester: InsightSemester, measuredFrom: number) {
	return eventSemesterRange(semester.semester, semester.year).start >= measuredFrom;
}

export function prikkerBySemester(
	rows: readonly PrikkRow[],
	registrantsOf: (code: string) => ReadonlySet<string> | undefined,
) {
	const byCode = new Map<string, { prikker: number; users: Set<string> }>();
	for (const row of rows) {
		const semester = insightSemesterOf(row.at);
		if (!semester) continue;
		const code = semesterCode(semester);
		const entry = byCode.get(code) ?? { prikker: 0, users: new Set<string>() };
		entry.prikker += row.severity;
		const registrants = registrantsOf(code);
		if (registrants?.has(row.userId)) entry.users.add(row.userId);
		byCode.set(code, entry);
	}
	return new Map<string, SemesterPrikker>(
		[...byCode].map(([code, entry]) => [
			code,
			{ code, prikker: entry.prikker, studentsWithPrikk: entry.users.size },
		]),
	);
}

export function earlierPrikkSplit(
	rows: readonly PrikkRow[],
	semester: InsightSemester,
	registrants: ReadonlySet<string>,
) {
	const { start, end } = eventSemesterRange(semester.semester, semester.year);
	const inSemester = new Set<string>();
	const earlier = new Set<string>();
	for (const row of rows) {
		if (!registrants.has(row.userId)) continue;
		if (row.at < start) earlier.add(row.userId);
		else if (row.at < end) inSemester.add(row.userId);
	}
	const withEarlier = [...inSemester].filter((userId) => earlier.has(userId)).length;
	return { withEarlier, first: inSemester.size - withEarlier };
}
