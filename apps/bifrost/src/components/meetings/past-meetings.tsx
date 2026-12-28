"use client";

import type { api } from "@workspace/backend/convex/api";
import { meetingSemester } from "@workspace/shared/board-meetings";
import { semesterName } from "@workspace/shared/semester/labels";
import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Fold } from "@workspace/ui/components/fold";
import { useBrowserOptIn } from "@workspace/ui/hooks/use-browser-opt-in";
import { cn } from "@workspace/ui/lib/utils";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { AddPastMeetingsButton } from "./add-past-meetings-button";
import type { Meeting } from "./meeting-overview";

export type ArchivedMeeting = FunctionReturnType<typeof api.boardMeetings.archive.list>[number];

type PastMeeting = Readonly<{
	href: string;
	date: string;
	secretary?: string;
	name?: string;
	cancelled?: boolean;
}>;

function mergeBySemester(past: readonly Meeting[], archive: readonly ArchivedMeeting[]) {
	const semesters = new Map<string, PastMeeting[]>();
	const meetings: PastMeeting[] = [
		...past.map(({ _id, date, secretary, status }) => ({
			href: `/meetings/${_id}`,
			date,
			secretary,
			cancelled: status === "cancelled",
		})),
		...archive.map(({ _id, date, secretary, name }) => ({
			href: `/meetings/archive/${_id}`,
			date,
			secretary,
			name,
		})),
	].sort((a, b) => b.date.localeCompare(a.date));
	for (const meeting of meetings) {
		const { term, year } = meetingSemester(meeting.date);
		const semester = semesterName(term, year);
		semesters.set(semester, [...(semesters.get(semester) ?? []), meeting]);
	}
	return [...semesters];
}

function PastMeetingItem({ href, date, secretary, name, cancelled }: PastMeeting) {
	return (
		<li className="relative grid min-h-11 gap-x-4 border-b px-4 py-2 text-sm last:border-b-0 hover:bg-muted/40 has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset sm:grid-cols-[13rem_20rem_1fr] sm:items-center">
			<Link
				href={href}
				className={cn(
					"font-medium tabular-nums outline-none after:absolute after:inset-0",
					cancelled && "text-muted-foreground line-through",
				)}
			>
				{capitalize(formatSemesterDay(date, "longNoYear"))}
			</Link>
			<span className="text-muted-foreground">{secretary && `Referent: ${secretary}`}</span>
			<span>{cancelled ? "Avlyst" : name}</span>
		</li>
	);
}

export function PastMeetings({
	past,
	archive,
}: Readonly<{ past: readonly Meeting[]; archive: readonly ArchivedMeeting[] }>) {
	const canImport = useBrowserOptIn("meetingImport");
	const semesters = mergeBySemester(past, archive);
	if (semesters.length === 0 && !canImport) return null;
	return (
		<section className="grid gap-2">
			<div className="flex items-center justify-between gap-2">
				<h3 className="flex items-baseline gap-2 text-sm font-medium">
					Tidligere møter
					<span className="font-normal text-muted-foreground tabular-nums">
						{past.length + archive.length}
					</span>
				</h3>
				{canImport && <AddPastMeetingsButton />}
			</div>
			{semesters.map(([semester, meetings], index) => (
				<Fold
					key={semester}
					open={index === 0}
					className="overflow-hidden text-sm"
					title={
						<>
							{semester}
							<span className="font-normal text-muted-foreground tabular-nums">
								{meetings.length}
							</span>
						</>
					}
				>
					<ul>
						{meetings.map((meeting) => (
							<PastMeetingItem key={meeting.href} {...meeting} />
						))}
					</ul>
				</Fold>
			))}
		</section>
	);
}
