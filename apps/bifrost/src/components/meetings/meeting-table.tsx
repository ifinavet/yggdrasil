"use client";

import { formatSemesterDay } from "@workspace/shared/time";
import { capitalize } from "@workspace/shared/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";
import { Fragment, useState } from "react";
import type { Meeting } from "./meeting-overview";
import { MovePanel } from "./move-panel";

const COLUMNS = 4;

const longDay = (date: string) => formatSemesterDay(date, "longNoYear");
const dayAndMonth = (date: string) => longDay(date).split(" ").slice(1).join(" ");

function NoticeStatus({ meeting }: Readonly<{ meeting: Meeting }>) {
	const { status, collision, noticeOn, error } = meeting;
	const day = noticeOn && dayAndMonth(noticeOn);
	if (status === "held") return null;
	if (status === "cancelled") return <Badge variant="secondary">Avlyst</Badge>;
	if (status === "failed")
		return <span className="text-destructive">Innkallingen feilet. {error}</span>;
	return (
		<div className="grid justify-items-start gap-1">
			{status === "sent" && (
				<Badge variant="secondary" className="whitespace-normal">
					Sendt {day}
				</Badge>
			)}
			{status === "planned" && <span className="text-muted-foreground">Sendes {day}</span>}
			{collision && (
				<Badge variant="outline" className="border-warning whitespace-normal">
					Kolliderer med {collision}
				</Badge>
			)}
		</div>
	);
}

function MeetingRow({
	meeting,
	open,
	onToggle,
}: Readonly<{ meeting: Meeting; open: boolean; onToggle: () => void }>) {
	const { date, time, room, status, docUrl } = meeting;
	const cancelled = status === "cancelled";
	const movable = !cancelled && status !== "held";
	return (
		<Fragment>
			<TableRow className={cn(cancelled && "text-muted-foreground")}>
				<TableCell className="max-sm:whitespace-normal">
					<span className={cn("font-medium", cancelled && "line-through")}>
						{capitalize(longDay(date))} kl. {time}
					</span>
					<span className="block text-muted-foreground sm:hidden">{room}</span>
				</TableCell>
				<TableCell className="max-sm:hidden">{room}</TableCell>
				<TableCell className="whitespace-normal">
					<NoticeStatus meeting={meeting} />
				</TableCell>
				<TableCell>
					<div className="flex justify-end gap-2 max-sm:flex-col max-sm:items-end">
						{docUrl && (
							<Button variant="ghost" size="sm" asChild>
								<a href={docUrl} target="_blank" rel="noopener noreferrer">
									{status === "held" ? "Åpne referat" : "Åpne saksliste"}
								</a>
							</Button>
						)}
						{movable && (
							<Button
								variant="outline"
								size="sm"
								aria-expanded={open}
								aria-label={`Flytt møtet ${longDay(date)}`}
								onClick={onToggle}
							>
								Flytt
							</Button>
						)}
					</div>
				</TableCell>
			</TableRow>
			{open && movable && (
				<TableRow className="hover:bg-transparent">
					<TableCell colSpan={COLUMNS} className="bg-muted/40 p-4 whitespace-normal">
						<MovePanel meeting={meeting} onClose={onToggle} />
					</TableCell>
				</TableRow>
			)}
		</Fragment>
	);
}

export function MeetingTable({
	title,
	meetings,
}: Readonly<{ title: string; meetings: readonly Meeting[] }>) {
	const [openId, setOpenId] = useState<Meeting["_id"]>();

	return (
		<section className="grid gap-2">
			<h3 className="font-semibold">{title}</h3>
			<div className="overflow-hidden rounded-lg border">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Tidspunkt</TableHead>
							<TableHead className="max-sm:hidden">Rom</TableHead>
							<TableHead>Innkalling</TableHead>
							<TableHead>
								<span className="sr-only">Handlinger</span>
							</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{meetings.map((meeting) => (
							<MeetingRow
								key={meeting._id}
								meeting={meeting}
								open={openId === meeting._id}
								onToggle={() => setOpenId(openId === meeting._id ? undefined : meeting._id)}
							/>
						))}
						{meetings.length === 0 && (
							<TableRow>
								<TableCell colSpan={COLUMNS} className="text-muted-foreground">
									Ingen møter er planlagt.
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			</div>
		</section>
	);
}
