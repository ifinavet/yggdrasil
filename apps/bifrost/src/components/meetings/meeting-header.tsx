"use client";

import { api } from "@workspace/backend/convex/api";
import { formatDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { useQuery } from "convex/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { getMeetingYear, type MeetingEntry, mergeMeetings } from "./history";

function StepButton({ meeting, label }: Readonly<{ meeting?: MeetingEntry; label: string }>) {
	const isPrevious = label === "Forrige møte";
	const content = (
		<>
			{isPrevious && <ChevronLeft aria-hidden />}
			{meeting ? formatDay(meeting.date) : label}
			{!isPrevious && <ChevronRight aria-hidden />}
		</>
	);
	if (!meeting)
		return (
			<Button variant="outline" size="sm" disabled className="min-w-32">
				{content}
			</Button>
		);
	return (
		<Button variant="outline" size="sm" asChild className="min-w-32">
			<Link
				href={meeting.href}
				aria-label={`${label}, ${formatDay(meeting.date)} ${getMeetingYear(meeting.date)}`}
			>
				{content}
			</Link>
		</Button>
	);
}

export function MeetingHeader({ href, date }: Readonly<{ href: string; date?: string }>) {
	const lists = useQuery(api.boardMeetings.meetings.list, {});
	const archive = useQuery(api.boardMeetings.archive.list, {});
	const meetings =
		lists && archive ? mergeMeetings([...lists.upcoming, ...lists.past], archive) : [];
	const index = meetings.findIndex((meeting) => meeting.href === href);
	const title = date ? `Styremøte ${formatDay(date)} ${getMeetingYear(date)}` : "Styremøte";

	return (
		<div className="flex flex-wrap items-center justify-between gap-2">
			<PageBreadcrumb
				trail={[
					{
						label: "Styremøter",
						href: date ? `/meetings?year=${getMeetingYear(date)}` : "/meetings",
					},
					{ label: title },
				]}
			/>
			{date && (
				<nav aria-label="Andre styremøter" className="flex gap-2">
					<StepButton label="Forrige møte" meeting={index < 0 ? undefined : meetings[index + 1]} />
					<StepButton label="Neste møte" meeting={index > 0 ? meetings[index - 1] : undefined} />
				</nav>
			)}
		</div>
	);
}
