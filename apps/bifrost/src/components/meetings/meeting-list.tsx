"use client";

import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { CircleAlert, FileText } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { isEditable, RoomField, SecretaryField, TimeField } from "./inline-fields";
import type { BoardMember, Meeting } from "./meeting-overview";
import { MovePanel } from "./move-panel";

const longDay = (date: string) => formatSemesterDay(date, "longNoYear");
const dayAndMonth = (date: string) => longDay(date).split(" ").slice(1).join(" ");

function Alert({ className, children }: Readonly<{ className: string; children: string }>) {
	return (
		<span className={cn("flex items-start gap-2", className)}>
			<CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
			{children}
		</span>
	);
}

export function NoticeStatus({ meeting }: Readonly<{ meeting: Meeting }>) {
	const { status, collision, noticeOn, error } = meeting;
	const day = noticeOn && dayAndMonth(noticeOn);
	if (status === "held") return null;
	if (status === "cancelled") return <span>Avlyst</span>;
	if (status === "failed")
		return (
			<Alert className="text-destructive">{`Innkallingen feilet. ${error ?? ""}`.trim()}</Alert>
		);
	return (
		<div className="grid gap-0.5">
			{status === "sent" && <span>Innkalling sendt {day}</span>}
			{status === "planned" && (
				<span className="text-muted-foreground">Innkalling sendes {day}</span>
			)}
			{collision && <Alert className="text-attention">{`Kolliderer med ${collision}`}</Alert>}
		</div>
	);
}

export function MoveButton({
	meeting,
	open,
	onToggle,
}: Readonly<{ meeting: Meeting; open: boolean; onToggle: () => void }>) {
	if (!isEditable(meeting)) return null;
	return (
		<Button
			variant="outline"
			size="sm"
			className="relative"
			aria-expanded={open}
			aria-label={`Flytt møtet ${longDay(meeting.date)}`}
			onClick={onToggle}
		>
			Flytt
		</Button>
	);
}

type MeetingProps = Readonly<{ meeting: Meeting; board: readonly BoardMember[] }>;

function LabelledSecretary({ meeting, board }: MeetingProps) {
	if (!isEditable(meeting) && !meeting.secretary) return <span />;
	return (
		<div className="flex items-center gap-3">
			Referent:
			<SecretaryField meeting={meeting} board={board} />
		</div>
	);
}

export function NextMeeting({ meeting, board }: MeetingProps) {
	const [open, setOpen] = useState(false);
	const { _id, date, docUrl } = meeting;
	const toggle = () => setOpen(!open);

	return (
		<section className="grid gap-2">
			<h3 className="text-sm font-medium">Neste styremøte</h3>
			<div className="overflow-hidden rounded-lg border bg-card">
				<div className="flex flex-wrap items-center justify-between gap-4 p-4">
					<div className="grid gap-1 text-sm">
						<p className="text-2xl font-semibold tracking-tight">{capitalize(longDay(date))}</p>
						<div className="flex flex-wrap items-center gap-x-4">
							<TimeField meeting={meeting} />
							<RoomField meeting={meeting} />
							<LabelledSecretary meeting={meeting} board={board} />
						</div>
						<NoticeStatus meeting={meeting} />
					</div>
					<div className="flex items-center gap-2">
						<MoveButton meeting={meeting} open={open} onToggle={toggle} />
						{docUrl && (
							<Button size="sm" asChild>
								<Link href={`/meetings/${_id}`}>
									<FileText aria-hidden /> Åpne saksliste
								</Link>
							</Button>
						)}
					</div>
				</div>
				{open && <MovePanel meeting={meeting} onClose={toggle} />}
			</div>
		</section>
	);
}

function MeetingItem({ meeting, board }: MeetingProps) {
	const [open, setOpen] = useState(false);
	const { _id, date, status } = meeting;
	const cancelled = status === "cancelled";
	const toggle = () => setOpen(!open);

	return (
		<li className="border-b last:border-b-0">
			<div className="relative flex min-h-13 items-center justify-between gap-4 px-4 py-2 text-sm hover:bg-muted/40 has-[a:focus-visible]:ring-[3px] has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-inset">
				<div
					className={cn(
						"grid flex-1 gap-x-4 gap-y-0.5 lg:grid-cols-[10.5rem_3.5rem_6rem_13rem_1fr] lg:items-center",
						cancelled && "text-muted-foreground",
					)}
				>
					<p className={cn("font-medium tabular-nums", cancelled && "line-through")}>
						<Link href={`/meetings/${_id}`} className="outline-none after:absolute after:inset-0">
							{capitalize(longDay(date))}
						</Link>
					</p>
					<div className="flex flex-wrap items-center gap-x-4 text-muted-foreground tabular-nums lg:contents">
						<TimeField meeting={meeting} />
						<RoomField meeting={meeting} />
						<LabelledSecretary meeting={meeting} board={board} />
					</div>
					<NoticeStatus meeting={meeting} />
				</div>
				<MoveButton meeting={meeting} open={open} onToggle={toggle} />
			</div>
			{open && <MovePanel meeting={meeting} onClose={toggle} />}
		</li>
	);
}

export function MeetingList({
	title,
	meetings,
	board,
}: Readonly<{
	title: string;
	meetings: readonly Meeting[];
	board: readonly BoardMember[];
}>) {
	return (
		<section className="grid gap-2">
			<h3 className="flex items-baseline gap-2 text-sm font-medium">
				{title}
				<span className="font-normal text-muted-foreground tabular-nums">{meetings.length}</span>
			</h3>
			<ul className="overflow-hidden rounded-lg border">
				{meetings.map((meeting) => (
					<MeetingItem key={meeting._id} meeting={meeting} board={board} />
				))}
				{meetings.length === 0 && (
					<li className="px-4 py-3 text-sm text-muted-foreground">
						Ingen flere møter er planlagt.
					</li>
				)}
			</ul>
		</section>
	);
}
