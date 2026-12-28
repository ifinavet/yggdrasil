"use client";

import { api } from "@workspace/backend/convex/api";
import { formatSemesterDay } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ExternalLink, Settings } from "lucide-react";
import Link from "next/link";
import { MeetingTable } from "./meeting-table";
import { NewMeetingButton } from "./new-meeting-button";

type Meetings = FunctionReturnType<typeof api.boardMeetings.meetings.list>;
export type Meeting = Meetings["upcoming"][number];

function NextMeeting({ meeting }: Readonly<{ meeting: Meeting }>) {
	return (
		<section className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-4">
			<div>
				<h3 className="font-semibold">
					Neste styremøte: {formatSemesterDay(meeting.date, "longNoYear")}
				</h3>
				<p className="text-sm text-muted-foreground">
					Kl. {meeting.time} i {meeting.room}
				</p>
			</div>
			{meeting.docUrl && (
				<Button asChild>
					<a href={meeting.docUrl} target="_blank" rel="noopener noreferrer">
						<ExternalLink aria-hidden /> Åpne saksliste
					</a>
				</Button>
			)}
		</section>
	);
}

function MeetingLists({ configured, upcoming, past }: Readonly<Meetings>) {
	const next = upcoming.find(({ status }) => status !== "cancelled" && status !== "collides");

	if (!configured) {
		return (
			<div className="grid justify-items-start gap-3 rounded-lg border border-dashed p-6">
				<p>Velg når styret møtes, så lager Bifrost møtene, dokumentene og innkallingene.</p>
				<Button asChild>
					<Link href="/meetings/settings">Sett opp styremøter</Link>
				</Button>
			</div>
		);
	}
	return (
		<>
			{next && <NextMeeting meeting={next} />}
			<MeetingTable title="Kommende møter" meetings={upcoming} />
			{past.length > 0 && <MeetingTable title="Tidligere møter" meetings={past} />}
		</>
	);
}

export function MeetingOverview() {
	const meetings = useQuery(api.boardMeetings.meetings.list, {});

	return (
		<div className="grid gap-6">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-2xl font-semibold tracking-tight">Møter</h2>
				{meetings?.configured && (
					<div className="flex gap-2">
						<Button variant="outline" asChild>
							<Link href="/meetings/settings">
								<Settings aria-hidden /> Innstillinger
							</Link>
						</Button>
						<NewMeetingButton />
					</div>
				)}
			</div>
			{meetings ? <MeetingLists {...meetings} /> : <Skeleton className="h-96 w-full" />}
		</div>
	);
}
