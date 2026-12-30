"use client";

import { api } from "@workspace/backend/convex/api";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ListSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Settings } from "lucide-react";
import Link from "next/link";
import { MeetingList, NextMeeting } from "./meeting-list";
import { NewMeetingButton } from "./new-meeting-button";
import { PastMeetings } from "./past-meetings";

type Meetings = FunctionReturnType<typeof api.boardMeetings.meetings.list>;
export type Meeting = Meetings["upcoming"][number];
export type BoardMember = Meetings["board"][number];

function UpcomingMeetings({ configured, upcoming, board }: Readonly<Meetings>) {
	const next = upcoming.find(({ status }) => status !== "cancelled" && status !== "collides");

	if (!configured) {
		return (
			<Box className="grid justify-items-start gap-4 p-4 text-sm">
				<p>Velg når styret møtes, så lager Bifrost møtene, dokumentene og innkallingene.</p>
				<Button asChild>
					<Link href="/meetings/settings">Sett opp styremøter</Link>
				</Button>
			</Box>
		);
	}
	return (
		<>
			{next && <NextMeeting meeting={next} board={board} />}
			<MeetingList
				title="Kommende møter"
				board={board}
				meetings={upcoming.filter((meeting) => meeting !== next)}
			/>
		</>
	);
}

export function MeetingOverview() {
	const meetings = useQuery(api.boardMeetings.meetings.list, {});
	const archive = useQuery(api.boardMeetings.archive.list, {});

	return (
		<div className="grid gap-6">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<Heading>Styremøter</Heading>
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
			{meetings && archive ? (
				<>
					<UpcomingMeetings {...meetings} />
					<PastMeetings past={meetings.past} archive={archive} />
				</>
			) : (
				<LoadingRegion label="Laster møter" className="grid gap-6">
					<ListSkeleton rows={1} />
					<ListSkeleton rows={5} />
				</LoadingRegion>
			)}
		</div>
	);
}
