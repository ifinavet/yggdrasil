"use client";

import { api } from "@workspace/backend/convex/api";
import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ExternalLink } from "lucide-react";
import { type ReactNode, useState } from "react";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { MoveButton, NoticeStatus } from "./meeting-list";
import { MovePanel } from "./move-panel";
import { SecretarySelect } from "./secretary-select";

export type MeetingDetails = NonNullable<FunctionReturnType<typeof api.boardMeetings.meetings.get>>;

function Fact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
	return (
		<div className="grid content-start gap-1">
			<dt className="text-muted-foreground">{label}</dt>
			<dd className="flex min-h-8 items-center">{children}</dd>
		</div>
	);
}

function Minutes({
	docUrl,
	status,
}: Readonly<Pick<MeetingDetails["meeting"], "docUrl" | "status">>) {
	if (docUrl) {
		return (
			<div className="grid gap-2">
				<iframe
					src={docUrl}
					title="Saksliste og referat"
					className="h-[calc(100svh-12rem)] min-h-120 w-full rounded-lg border"
				/>
				<p className="text-sm text-muted-foreground">
					Får du ikke redigert her? Åpne dokumentet i Google Docs.
				</p>
			</div>
		);
	}
	const upcoming = status !== "held" && status !== "cancelled";
	return (
		<p className="rounded-lg border bg-card p-4 text-sm">
			{upcoming
				? "Navet Bot lager sakslisten når innkallingen sendes."
				: "Møtet har ikke noe dokument."}
		</p>
	);
}

function Details({ meeting, chair, secretaryId, board }: Readonly<MeetingDetails>) {
	const [moving, setMoving] = useState(false);
	const { date, time, room, status, docUrl, secretary } = meeting;
	const editable = status !== "held" && status !== "cancelled";
	const toggle = () => setMoving(!moving);

	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<h2 className="text-2xl font-semibold tracking-tight">
					{capitalize(formatSemesterDay(date, "longNoYear"))}
				</h2>
				<div className="flex gap-2">
					<MoveButton meeting={meeting} open={moving} onToggle={toggle} />
					{docUrl && (
						<Button size="sm" asChild>
							<a href={docUrl} target="_blank" rel="noopener noreferrer">
								<ExternalLink aria-hidden /> Åpne i Google Docs
							</a>
						</Button>
					)}
				</div>
			</div>
			<div className="overflow-hidden rounded-lg border bg-card">
				<dl className="flex flex-wrap gap-x-10 gap-y-4 p-4 text-sm">
					<Fact label="Tid">Kl. {time}</Fact>
					<Fact label="Rom">{room}</Fact>
					{editable && chair && <Fact label="Ordstyrer">{chair}</Fact>}
					<Fact label="Referent">
						{editable ? (
							<SecretarySelect meeting={meeting} secretaryId={secretaryId} board={board} />
						) : (
							(secretary ?? "Ikke valgt")
						)}
					</Fact>
					{status !== "held" && (
						<Fact label="Status">
							<NoticeStatus meeting={meeting} />
						</Fact>
					)}
				</dl>
				{moving && <MovePanel meeting={meeting} onClose={toggle} />}
			</div>
			<Minutes docUrl={docUrl} status={status} />
		</>
	);
}

export function MeetingView({ meetingId }: Readonly<{ meetingId: string }>) {
	const details = useQuery(api.boardMeetings.meetings.get, { meetingId });
	const title = details ? `Styremøte ${formatSemesterDay(details.meeting.date)}` : "Styremøte";

	return (
		<div className="grid gap-6">
			<PageBreadcrumb trail={[{ label: "Møter", href: "/meetings" }, { label: title }]} />
			{details === undefined && <Skeleton className="h-96 w-full" />}
			{details === null && <p>Møtet finnes ikke lenger.</p>}
			{details && <Details {...details} />}
		</div>
	);
}
