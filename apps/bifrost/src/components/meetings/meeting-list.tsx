"use client";

import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { cn } from "@workspace/ui/lib/utils";
import { CircleAlert, FileText } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Meeting } from "./meeting-overview";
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
	const { date, status } = meeting;
	if (status === "cancelled" || status === "held") return null;
	return (
		<Button
			variant="outline"
			size="sm"
			aria-expanded={open}
			aria-label={`Flytt møtet ${longDay(date)}`}
			onClick={onToggle}
		>
			Flytt
		</Button>
	);
}

export function NextMeeting({ meeting }: Readonly<{ meeting: Meeting }>) {
	const [open, setOpen] = useState(false);
	const { _id, date, time, room, secretary, docUrl } = meeting;
	const toggle = () => setOpen(!open);

	return (
		<section className="grid gap-2">
			<h3 className="text-sm font-medium">Neste styremøte</h3>
			<div className="overflow-hidden rounded-lg border bg-card">
				<div className="flex flex-wrap items-center justify-between gap-4 p-4">
					<div className="grid gap-1 text-sm">
						<p className="text-2xl font-semibold tracking-tight">{capitalize(longDay(date))}</p>
						<p>
							Kl. {time} i {room}
							{secretary && `, ${secretary} er referent`}
						</p>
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

function MeetingItem({ meeting }: Readonly<{ meeting: Meeting }>) {
	const [open, setOpen] = useState(false);
	const { _id, date, time, room, secretary, status } = meeting;
	const cancelled = status === "cancelled";
	const toggle = () => setOpen(!open);

	return (
		<li className="border-b last:border-b-0">
			<div className="flex min-h-13 items-center justify-between gap-4 px-4 py-2 text-sm">
				<div
					className={cn(
						"grid flex-1 gap-x-4 gap-y-0.5 sm:grid-cols-[10.5rem_4rem_5rem_9.5rem_1fr] sm:items-center",
						cancelled && "text-muted-foreground",
					)}
				>
					<p className={cn("font-medium tabular-nums", cancelled && "line-through")}>
						<Link href={`/meetings/${_id}`} className="underline-offset-4 hover:underline">
							{capitalize(longDay(date))}
						</Link>
					</p>
					<p className="flex flex-wrap gap-3 text-muted-foreground tabular-nums sm:contents">
						<span>kl. {time}</span>
						<span>{room}</span>
						<span>{secretary && `Referent: ${secretary}`}</span>
					</p>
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
}: Readonly<{ title: string; meetings: readonly Meeting[] }>) {
	return (
		<section className="grid gap-2">
			<h3 className="flex items-baseline gap-2 text-sm font-medium">
				{title}
				<span className="font-normal text-muted-foreground tabular-nums">{meetings.length}</span>
			</h3>
			<ul className="overflow-hidden rounded-lg border">
				{meetings.map((meeting) => (
					<MeetingItem key={meeting._id} meeting={meeting} />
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
