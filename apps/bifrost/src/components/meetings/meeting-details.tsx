"use client";

import { api } from "@workspace/backend/convex/api";
import { formatDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Heading } from "@workspace/ui/components/title";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ExternalLink } from "lucide-react";
import { type ReactNode, useState } from "react";
import { RoomField, SecretaryField, TimeField } from "./inline-fields";
import { MeetingHeader } from "./meeting-header";
import { MoveButton, NoticeStatus } from "./meeting-list";
import { Minutes } from "./minutes";
import { MovePanel } from "./move-panel";

export type MeetingDetails = NonNullable<FunctionReturnType<typeof api.boardMeetings.meetings.get>>;

export function Fact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<div className="grid content-start gap-1">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="flex min-h-8 items-center">{children}</dd>
		</div>
	);
}

export function DocButton({ docUrl }: Readonly<{ docUrl: string }>) {
	return (
		<Button size="sm" asChild>
			<a href={docUrl} target="_blank" rel="noopener noreferrer">
				<ExternalLink aria-hidden /> Åpne i Google Docs
			</a>
		</Button>
	);
}

function Details({ meeting, chair, board, straffepils }: Readonly<MeetingDetails>) {
	const [moving, setMoving] = useState(false);
	const { date, status, docUrl } = meeting;
	const toggle = () => setMoving(!moving);

	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<Heading>{capitalize(formatDay(date, "longNoYear"))}</Heading>
				<div className="flex gap-2">
					<MoveButton meeting={meeting} open={moving} onToggle={toggle} />
					{docUrl && <DocButton docUrl={docUrl} />}
				</div>
			</div>
			<Box className="overflow-hidden">
				<dl className="flex flex-wrap gap-x-10 gap-y-4 p-4 text-sm">
					<Fact label="Tid">
						<TimeField meeting={meeting} />
					</Fact>
					<Fact label="Rom">
						<RoomField meeting={meeting} />
					</Fact>
					{chair && <Fact label="Ordstyrer">{chair}</Fact>}
					<Fact label="Referent">
						<SecretaryField meeting={meeting} board={board} />
					</Fact>
					{straffepils.length > 0 && (
						<Fact label="Straffepils">
							{straffepils
								.map(({ name, count }) => (count > 1 ? `${name} (${count})` : name))
								.join(", ")}
						</Fact>
					)}
					{status !== "held" && (
						<Fact label="Status">
							<NoticeStatus meeting={meeting} />
						</Fact>
					)}
				</dl>
				{moving && <MovePanel meeting={meeting} onClose={toggle} />}
			</Box>
			<Minutes id={meeting._id} docUrl={docUrl} status={status} />
		</>
	);
}

export function MeetingView({ meetingId }: Readonly<{ meetingId: string }>) {
	const details = useQuery(api.boardMeetings.meetings.get, { meetingId });

	return (
		<div className="grid gap-6">
			<MeetingHeader href={`/meetings/${meetingId}`} date={details?.meeting.date} />
			{details === undefined && <Skeleton className="h-96 w-full" />}
			{details === null && <p>Møtet finnes ikke lenger.</p>}
			{details && <Details {...details} />}
		</div>
	);
}
