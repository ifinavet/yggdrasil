"use client";

import { api } from "@workspace/backend/convex/api";
import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import type { ArchivedMeeting } from "./history";
import { DocButton, Fact } from "./meeting-details";
import { MeetingHeader } from "./meeting-header";
import { Minutes } from "./minutes";

function Details({ meeting }: Readonly<{ meeting: ArchivedMeeting }>) {
	const { date, name, chair, secretary, docUrl } = meeting;
	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-2xl font-semibold tracking-tight">
					{capitalize(formatSemesterDay(date, "longNoYear"))} {date.slice(0, 4)}
				</h2>
				<DocButton docUrl={docUrl} />
			</div>
			{(name || chair || secretary) && (
				<dl className="flex flex-wrap gap-x-10 gap-y-4 rounded-lg border bg-card p-4 text-sm">
					{name && <Fact label="Møte">{name}</Fact>}
					{chair && <Fact label="Ordstyrer">{chair}</Fact>}
					{secretary && <Fact label="Referent">{secretary}</Fact>}
				</dl>
			)}
			<Minutes id={meeting._id} docUrl={docUrl} status="held" />
		</>
	);
}

export function ArchivedMeetingView({ archiveId }: Readonly<{ archiveId: string }>) {
	const meeting = useQuery(api.boardMeetings.archive.get, { archiveId });

	return (
		<div className="grid gap-6">
			<MeetingHeader href={`/meetings/archive/${archiveId}`} date={meeting?.date} />
			{meeting === undefined && <Skeleton className="h-96 w-full" />}
			{meeting === null && <p>Møtet finnes ikke lenger.</p>}
			{meeting && <Details meeting={meeting} />}
		</div>
	);
}
