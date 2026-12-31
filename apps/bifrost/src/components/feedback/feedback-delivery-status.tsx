"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { pluralize } from "@workspace/shared/utils";
import { Badge } from "@workspace/ui/components/badge";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card";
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
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { CreateReportNowButton } from "./create-report-now-button";
import { CAMPAIGN_STATUS_BADGES } from "./status-labels";

type DeliveryStatus = NonNullable<
	FunctionReturnType<typeof api.feedback.delivery.status.getEventFeedbackDelivery>
>;

function formatSchedule({ status, opensAt, closesAt }: DeliveryStatus) {
	const formatTimestamp = (timestamp: number) => formatOsloDate(timestamp, "d. MMM 'kl.' HH:mm");
	if (status === "scheduled") return `Sendes ${formatTimestamp(opensAt)}`;
	if (status === "open") return `Stenger ${formatTimestamp(closesAt)}`;
	if (status === "closed") return `Stengt ${formatTimestamp(closesAt)}`;
	return null;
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

export function FeedbackDeliveryStatus({ eventId }: Readonly<{ eventId: Id<"events"> }>) {
	const delivery = useQuery(api.feedback.delivery.status.getEventFeedbackDelivery, { eventId });
	if (!delivery) return null;
	const badge = CAMPAIGN_STATUS_BADGES[delivery.status];
	const schedule = formatSchedule(delivery);
	return (
		<Card>
			<CardHeader>
				<div className="flex items-center justify-between gap-3">
					<CardTitle>Utsending</CardTitle>
					<Badge variant={badge.variant}>{badge.label}</Badge>
				</div>
				{schedule && <p className="text-sm text-muted-foreground">{schedule}</p>}
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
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
				{delivery.invited > 0 && (
					<div className="flex flex-col gap-1.5 text-sm tabular-nums">
						<div className="flex justify-between">
							<span>Svar</span>
							<span>
								{delivery.responded} av {delivery.invited}
							</span>
						</div>
						<div className="h-1.5 overflow-hidden rounded-full bg-muted">
							<div
								className="h-full rounded-full bg-primary-text"
								style={{ width: `${(delivery.responded / delivery.invited) * 100}%` }}
							/>
						</div>
					</div>
				)}
				{delivery.skippedOrganizers > 0 && (
					<p className="text-sm text-muted-foreground">
						{pluralize(delivery.skippedOrganizers, "arrangør", "arrangører")} får ikke skjemaet
					</p>
				)}
				{delivery.status === "open" && delivery.responded > 0 && (
					<CreateReportNowButton eventId={eventId} />
				)}
				{delivery.failed > 0 && (
					<Note tone="bad" role="alert">
						{delivery.failed} utsendelser feilet.
					</Note>
				)}
				{delivery.failure && (
					<Note
						tone="bad"
						role="alert"
						action={
							<Button asChild size="sm" variant="outline">
								<Link href="/events/feedback-forms">Publiser skjemaet</Link>
							</Button>
						}
					>
						{delivery.failure}
					</Note>
				)}
			</CardContent>
		</Card>
	);
}
