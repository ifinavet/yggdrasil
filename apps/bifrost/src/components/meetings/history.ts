import type { api } from "@workspace/backend/convex/api";
import { getMeetingSemester } from "@workspace/shared/board-meetings";
import { formatSemesterName } from "@workspace/shared/semester/labels";
import { formatDay } from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";
import { matchesSearchText } from "@/lib/search";
import type { Meeting } from "./meeting-overview";

export type ArchivedMeeting = FunctionReturnType<typeof api.boardMeetings.archive.list>[number];

export type MeetingEntry = Readonly<{
	href: string;
	date: string;
	secretary?: string;
	chair?: string;
	name?: string;
}>;

export const getMeetingYear = (date: string) => date.slice(0, 4);

function formatDateSemester(date: string) {
	const { term, year } = getMeetingSemester(date);
	return formatSemesterName(term, year);
}

export function mergeMeetings(
	meetings: readonly Meeting[],
	archive: readonly ArchivedMeeting[],
): MeetingEntry[] {
	const docUrls = new Set(meetings.map(({ docUrl }) => docUrl));
	return [
		...meetings.map(({ _id, date, secretary, status }) => ({
			href: `/meetings/${_id}`,
			date,
			secretary,
			name: status === "cancelled" ? "Avlyst" : undefined,
		})),
		...archive
			.filter(({ docUrl }) => !docUrls.has(docUrl))
			.map(({ _id, date, secretary, chair, name }) => ({
				href: `/meetings/archive/${_id}`,
				date,
				secretary,
				chair,
				name,
			})),
	].sort((a, b) => b.date.localeCompare(a.date));
}

export function groupBySemester(meetings: readonly MeetingEntry[]) {
	const semesters = new Map<string, MeetingEntry[]>();
	for (const meeting of meetings) {
		const semester = formatDateSemester(meeting.date);
		semesters.set(semester, [...(semesters.get(semester) ?? []), meeting]);
	}
	return [...semesters];
}

export function searchMeetings(meetings: readonly MeetingEntry[], search: string) {
	const words = search.trim().split(/\s+/);
	return meetings.filter(({ date, secretary, chair, name }) => {
		const [year, month, day] = date.split("-");
		const texts = [
			formatDay(date, "longNoYear"),
			`${day}.${month}.${year}`,
			`${Number(day)}.${Number(month)}.${year}`,
			formatDateSemester(date),
			secretary,
			chair,
			name,
		];
		return words.every((word) => matchesSearchText(texts, word));
	});
}
