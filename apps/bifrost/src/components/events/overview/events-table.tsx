"use client";

import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Badge } from "@workspace/ui/components/badge";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { buildOrganizerMarker } from "@/components/common/organizer-role";
import { LIST_CELL, LIST_HEAD } from "@/components/common/table-classes";
import {
	CAMPAIGN_STATUS_BADGES,
	REPORT_DELIVERY_LABELS,
	REPORT_STATUS_LABELS,
} from "@/components/feedback/status-labels";
import { useSelectedEventsStore } from "@/lib/stores/selected-events";
import {
	buildEventHref,
	describeRegistrations,
	type FeedbackStatus,
	groupByMonth,
	type OverviewEvent,
} from "./sections";

const FEEDBACK_BADGE: Record<FeedbackStatus, { variant: "default" | "secondary"; label: string }> =
	{
		draft: { variant: "default", label: REPORT_STATUS_LABELS.draft },
		delivered: { variant: "secondary", label: REPORT_DELIVERY_LABELS.delivered },
		open: CAMPAIGN_STATUS_BADGES.open,
		scheduled: CAMPAIGN_STATUS_BADGES.scheduled,
		archived: { variant: "secondary", label: "Fra arkivet" },
	};

function Registrations({ event, now }: Readonly<{ event: OverviewEvent; now: number }>) {
	const summary = describeRegistrations(event, now);
	if (summary.kind === "note") {
		return <span className="text-muted-foreground">{summary.text}</span>;
	}
	return (
		<div className="whitespace-nowrap tabular-nums">
			{summary.registered} / {summary.limit}
			{summary.waitlist ? (
				<span className="block text-xs text-muted-foreground">
					{summary.waitlist} på venteliste
				</span>
			) : null}
		</div>
	);
}

function SelectEvent({ event }: Readonly<{ event: OverviewEvent }>) {
	const selected = useSelectedEventsStore((state) => state.events.includes(event._id));
	const addEvent = useSelectedEventsStore((state) => state.addEvent);
	const removeEvent = useSelectedEventsStore((state) => state.removeEvent);

	return (
		<Checkbox
			aria-label={event.title}
			checked={selected}
			onCheckedChange={(checked) => (checked ? addEvent(event._id) : removeEvent(event._id))}
			className="relative z-10 align-middle"
		/>
	);
}

function SelectableRow({
	event,
	now,
	children,
}: Readonly<{ event: OverviewEvent; now: number; children: ReactNode }>) {
	const selected = useSelectedEventsStore((state) => state.events.includes(event._id));
	return (
		<TableRow
			data-state={selected ? "selected" : undefined}
			marker={buildOrganizerMarker(event.viewerRole, event.eventStart < now)}
			isLinkStretched
		>
			{children}
		</TableRow>
	);
}

function FeedbackBadge({ status }: Readonly<{ status: FeedbackStatus | null }>) {
	if (!status) return null;
	const { variant, label } = FEEDBACK_BADGE[status];
	return <Badge variant={variant}>{label}</Badge>;
}

export function EventsTable({
	events,
	now,
	hasFeedbackColumn = false,
	className,
}: Readonly<{
	events: OverviewEvent[];
	now: number;
	hasFeedbackColumn?: boolean;
	className?: string;
}>) {
	return (
		<Table className={className}>
			<TableHeader>
				<TableRow className="hover:bg-transparent">
					<TableHead className={`${LIST_HEAD} w-10 pr-0`} />
					<TableHead className={`${LIST_HEAD} w-[90px]`}>Dato</TableHead>
					<TableHead className={LIST_HEAD}>Arrangement</TableHead>
					<TableHead className={LIST_HEAD}>Hovedansvarlig</TableHead>
					<TableHead className={LIST_HEAD}>Påmeldte</TableHead>
					{hasFeedbackColumn ? <TableHead className={LIST_HEAD}>Tilbakemelding</TableHead> : null}
				</TableRow>
			</TableHeader>
			<TableBody className="text-sm">
				{groupByMonth(events).map((group) => (
					<Fragment key={group.key}>
						<TableRow className="bg-sidebar hover:bg-sidebar">
							<TableCell
								colSpan={hasFeedbackColumn ? 6 : 5}
								className="px-3 py-1.5 text-xs font-semibold text-muted-foreground first-letter:uppercase"
							>
								{group.label}
							</TableCell>
						</TableRow>
						{group.events.map((event) => (
							<SelectableRow key={event._id} event={event} now={now}>
								<TableCell className={`${LIST_CELL} w-10 pr-0`}>
									<SelectEvent event={event} />
								</TableCell>
								<TableCell className={`${LIST_CELL} whitespace-nowrap tabular-nums`}>
									{formatOsloDate(event.eventStart, DATE_PATTERNS.shortDate)}
									<span className="block text-xs text-muted-foreground">
										{formatOsloDate(event.eventStart, DATE_PATTERNS.time)}
									</span>
								</TableCell>
								<TableCell className={LIST_CELL}>
									<div className="flex min-w-0 items-center gap-3">
										<CompanyLogo name={event.companyName} url={event.companyLogoUrl} />
										<div>
											<Link
												href={buildEventHref(event)}
												className="block font-medium after:absolute after:inset-0"
											>
												{event.title}
											</Link>
											<span className="block text-xs text-muted-foreground">
												{event.companyName}
											</span>
										</div>
									</div>
								</TableCell>
								<TableCell className={LIST_CELL}>{event.leadName}</TableCell>
								<TableCell className={LIST_CELL}>
									<Registrations event={event} now={now} />
								</TableCell>
								{hasFeedbackColumn ? (
									<TableCell className={LIST_CELL}>
										<FeedbackBadge status={event.feedbackStatus} />
									</TableCell>
								) : null}
							</SelectableRow>
						))}
					</Fragment>
				))}
			</TableBody>
		</Table>
	);
}
