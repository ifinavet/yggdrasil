"use client";

import type { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { pluralize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { Note } from "@workspace/ui/components/note";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { cn } from "@workspace/ui/lib/utils";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";

export type FeedbackDelivery =
	FunctionReturnType<typeof api.feedback.delivery.status.getEventFeedbackDelivery> | undefined;
type DeliveryStatus = NonNullable<FeedbackDelivery>;

export function formatDeliverySchedule({ status, opensAt, closesAt }: DeliveryStatus) {
	const formatTimestamp = (timestamp: number) => formatOsloDate(timestamp, "d. MMM 'kl.' HH:mm");
	if (status === "scheduled") return `Sendes ${formatTimestamp(opensAt)}`;
	if (status === "open") return `Stenger ${formatTimestamp(closesAt)}`;
	if (status === "closed") return `Stengt ${formatTimestamp(closesAt)}`;
	return "Avbrutt";
}

function RoundRow({
	round,
	at,
	sent,
	delivered,
	failed,
}: Readonly<DeliveryStatus["rounds"][number]>) {
	const pending = sent === 0 && at > Date.now();
	return (
		<TableRow className={cn(pending && "text-muted-foreground")}>
			<TableCell>
				{round === 0 ? "Skjema" : "Påminnelse"}
				<span className="ml-2 text-muted-foreground">
					{formatOsloDate(at, DATE_PATTERNS.shortDate)}
				</span>
			</TableCell>
			<TableCell className="text-right">{pending ? null : sent}</TableCell>
			<TableCell className="text-right">{pending ? null : delivered}</TableCell>
			<TableCell className={cn("text-right", failed > 0 && "font-semibold text-destructive")}>
				{pending ? null : failed}
			</TableCell>
		</TableRow>
	);
}

export function FeedbackDeliveryDetails({ delivery }: Readonly<{ delivery: DeliveryStatus }>) {
	return (
		<div className="flex flex-col gap-4">
			<p className="text-sm text-muted-foreground">{formatDeliverySchedule(delivery)}</p>
			{delivery.status !== "cancelled" && (
				<Table className="tabular-nums">
					<TableHeader>
						<TableRow>
							<TableHead />
							<TableHead className="text-right">Sendt</TableHead>
							<TableHead className="text-right">Levert</TableHead>
							<TableHead className="text-right">Feilet</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{delivery.rounds.map((round) => (
							<RoundRow key={round.round} {...round} />
						))}
					</TableBody>
				</Table>
			)}
			{delivery.skippedOrganizers > 0 && (
				<p className="text-sm text-muted-foreground">
					{pluralize(delivery.skippedOrganizers, "arrangør", "arrangører")} får ikke skjemaet
				</p>
			)}
		</div>
	);
}

export function FeedbackDeliveryNotes({
	delivery: { failed, failure },
}: Readonly<{ delivery: DeliveryStatus }>) {
	return (
		<>
			{failed > 0 && (
				<Note tone="bad" role="alert">
					{pluralize(failed, "utsendelse", "utsendelser")} feilet.
				</Note>
			)}
			{failure && (
				<Note
					tone="bad"
					role="alert"
					action={
						<Button asChild size="sm" variant="outline">
							<Link href="/events/feedback-forms">Publiser skjemaet</Link>
						</Button>
					}
				>
					{failure}
				</Note>
			)}
		</>
	);
}
