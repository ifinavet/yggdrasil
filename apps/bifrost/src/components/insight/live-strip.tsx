"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { evenSamples, monotonePath } from "@workspace/shared/insight";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { Popover, PopoverContent, PopoverTrigger } from "@workspace/ui/components/popover";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { cn } from "@workspace/ui/lib/utils";
import { useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { MUTED_SERIES_COLOR, PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { useStableQuery } from "@/hooks/use-stable-query";
import {
	type EngagementAlert,
	opensLabel,
	type UpcomingData,
	type UpcomingEvent,
} from "./common/engagement-format";
import { UnregisterLogDialog } from "./common/unregister-log-dialog";
import { useInsight } from "./insight-context";
import { InsightPanel } from "./insight-panel";
import { TipMuted, TipSwatch, useTip } from "./tooltip";
import { useIsPhone, useMediaQuery } from "./use-insight-params";

const NARROW_QUERY = "(max-width: 1099px)";
const CURVE_WIDTH = 150;
const CURVE_HEIGHT = 34;
const CURVE_PAD = 4;
const CURVE_STEPS = 48;

function PaceCurve({
	event,
	now,
	hoverable = true,
}: Readonly<{ event: UpcomingEvent; now: number; hoverable?: boolean }>) {
	const curve = useQuery(api.engagement.queries.paceCurve, { eventId: event._id, now });
	const tip = useTip();
	if (!curve || event.status.kind === "notOpen") return <div className="h-8.5 w-37.5" />;
	const known = curve.points.filter(
		(point): point is typeof point & { actual: number } =>
			point.actual !== null && point.progress < curve.progress,
	);
	const registeredPoints = [
		...known.map((point) => ({ x: point.progress, y: point.actual })),
		{ x: curve.progress, y: curve.registered },
	];
	const typicalPoints = curve.points.flatMap((point) =>
		point.expected === null ? [] : [{ x: point.progress, y: point.expected }],
	);
	const registered = evenSamples(registeredPoints, 0, curve.progress, CURVE_STEPS);
	const typical = evenSamples(typicalPoints, 0, 1, CURVE_STEPS);
	const top = Math.max(1, curve.limit, curve.registered, ...typical.map((point) => point.y));
	const x = (progress: number) => CURVE_PAD + progress * (CURVE_WIDTH - 2 * CURVE_PAD);
	const y = (count: number) =>
		CURVE_HEIGHT - CURVE_PAD - (count / top) * (CURVE_HEIGHT - 2 * CURVE_PAD);
	const scaled = (points: readonly { x: number; y: number }[]) =>
		points.map((point) => ({ x: x(point.x), y: y(point.y) }));
	const tipProps = hoverable
		? tip(
				<div>
					<b className="font-semibold">Påmeldte nå: {curve.registered}</b>
					<div>
						<TipSwatch color={PRIMARY_SERIES_COLOR} />
						Dette arrangementet
					</div>
					{curve.baselineSize > 0 && curve.typical !== null && (
						<TipMuted>
							Typisk for samme produkt og størrelse: {curve.typical}, fra {curve.baselineSize}{" "}
							arrangementer
						</TipMuted>
					)}
				</div>,
			)
		: {};
	return (
		<svg
			viewBox={`0 0 ${CURVE_WIDTH} ${CURVE_HEIGHT}`}
			width={CURVE_WIDTH}
			height={CURVE_HEIGHT}
			role="img"
			aria-label="Påmeldingsforløp"
			className="outline-none"
			{...tipProps}
		>
			<title>Påmeldingsforløp</title>
			{typical.length > 1 && (
				<path
					d={monotonePath(scaled(typical))}
					fill="none"
					stroke={MUTED_SERIES_COLOR}
					strokeWidth="1.5"
					strokeDasharray="4 3"
				/>
			)}
			<path
				d={monotonePath(scaled(registered))}
				fill="none"
				stroke={PRIMARY_SERIES_COLOR}
				strokeWidth="2"
				strokeLinecap="round"
			/>
			<circle cx={x(curve.progress)} cy={y(curve.registered)} r="3" fill={PRIMARY_SERIES_COLOR} />
		</svg>
	);
}

const ALERT_LABELS: Record<EngagementAlert["rule"], string> = {
	unregisterWave: "Avmeldingsbølge",
	noRegistrations: "Ingen påmeldinger",
};

function alertLabel(alert: EngagementAlert) {
	return ALERT_LABELS[alert.rule];
}

function alertDetail(alert: EngagementAlert, event: UpcomingEvent) {
	return alert.detail ?? alert.summary.replace(` på ${event.title}, ${event.companyName}`, "");
}

function titleWithCompany(event: UpcomingEvent) {
	return event.title.toLowerCase().includes(event.companyName.toLowerCase())
		? event.title
		: `${event.title} med ${event.companyName}`;
}

function Seats({ event }: Readonly<{ event: UpcomingEvent }>) {
	if (event.status.kind === "notOpen") {
		return <span className="text-muted-foreground">{opensLabel(event.status.opensAt)}</span>;
	}
	return (
		<span>
			{event.registered} av {event.participationLimit}
		</span>
	);
}

type ShowLog = (target: { eventId: Id<"events">; title: string }) => void;

function AlertActions({
	alert,
	event,
	onShowLog,
	hideUntilHover = false,
}: Readonly<{
	alert: EngagementAlert;
	event: UpcomingEvent;
	onShowLog?: ShowLog;
	hideUntilHover?: boolean;
}>) {
	const dismissAlert = useMutation(api.engagement.alerts.dismissAlert);
	return (
		<span
			className={cn(
				"inline-flex gap-3",
				hideUntilHover &&
					"group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:hover)]:opacity-0",
			)}
		>
			{alert.rule === "unregisterWave" && (
				<Button
					type="button"
					variant="link"
					size="inline"
					onClick={() => onShowLog?.({ eventId: event._id, title: titleWithCompany(event) })}
				>
					Se avmeldinger
				</Button>
			)}
			<Button
				type="button"
				variant="link"
				size="inline"
				onClick={() => void dismissAlert({ alertId: alert._id })}
			>
				Avvis
			</Button>
		</span>
	);
}

function groupAlerts(alerts: readonly EngagementAlert[]) {
	const byEvent = new Map<Id<"events">, EngagementAlert[]>();
	for (const alert of alerts) {
		byEvent.set(alert.eventId, [...(byEvent.get(alert.eventId) ?? []), alert]);
	}
	return byEvent;
}

type UpcomingEventsProps = Readonly<{
	data: UpcomingData;
	now: number;
	actions: boolean;
	onShowLog?: ShowLog;
}>;

export function EventList({ data, actions, onShowLog }: Omit<UpcomingEventsProps, "now">) {
	const alertsByEvent = groupAlerts(data.alerts);
	return (
		<ul>
			{data.events.map((event) => (
				<li key={event._id} className="border-b px-3 py-2.5 last:border-b-0">
					<div className="wrap-break-word">{titleWithCompany(event)}</div>
					<div className="flex flex-wrap justify-between gap-x-3">
						<span className="text-muted-foreground">
							{formatOsloDate(event.eventStart, DATE_PATTERNS.shortDate)}
						</span>
						<span className="tabular-nums">
							<Seats event={event} />
						</span>
					</div>
					{alertsByEvent.get(event._id)?.map((alert) => (
						<div
							key={alert._id}
							className="flex flex-wrap justify-between gap-x-3 text-[13px] text-warning-surface-foreground"
						>
							{alertLabel(alert)}
							{actions && (
								<>
									<AlertActions alert={alert} event={event} onShowLog={onShowLog} />
									<span className="w-full">{alertDetail(alert, event)}</span>
								</>
							)}
						</div>
					))}
				</li>
			))}
		</ul>
	);
}

function EventTable({ data, now, actions, onShowLog }: UpcomingEventsProps) {
	const tip = useTip();
	const alertsByEvent = groupAlerts(data.alerts);
	return (
		<div className="overflow-x-auto">
			<table className="w-full border-collapse">
				<tbody>
					{data.events.map((event) => {
						const eventAlerts = alertsByEvent.get(event._id) ?? [];
						return (
							<tr key={event._id} className="group/row border-b last:border-b-0 hover:bg-muted">
								<td className="w-20 px-4 py-2 whitespace-nowrap text-muted-foreground">
									{formatOsloDate(event.eventStart, DATE_PATTERNS.shortDate)}
								</td>
								<td className="px-4 py-2">{titleWithCompany(event)}</td>
								<td className="w-42.5 px-4 py-2">
									<PaceCurve event={event} now={now} hoverable={actions} />
								</td>
								<td className="w-24 px-4 py-2 text-right whitespace-nowrap tabular-nums">
									<Seats event={event} />
								</td>
								<td className={cn("px-4 py-2", actions && "w-82.5")}>
									{eventAlerts.map((alert) => (
										<span key={alert._id} className="flex items-center gap-3">
											<span
												className="text-warning-surface-foreground outline-none"
												{...(actions
													? tip(
															<div>
																<b className="font-semibold">{alertLabel(alert)}</b>
																<div>{alertDetail(alert, event)}</div>
															</div>,
														)
													: {})}
											>
												{alertLabel(alert)}
											</span>
											{actions && (
												<AlertActions
													alert={alert}
													event={event}
													onShowLog={onShowLog}
													hideUntilHover
												/>
											)}
										</span>
									))}
								</td>
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}

const OPEN_DELAY_MS = 300;
const CLOSE_DELAY_MS = 150;

function CollapsedStrip({
	data,
	now,
	phone,
	narrow,
	showReveal,
	onReveal,
}: Readonly<{
	data: UpcomingData;
	now: number;
	phone: boolean;
	narrow: boolean;
	showReveal: boolean;
	onReveal: () => void;
}>) {
	const [open, setOpen] = useState(false);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	const cancelTimer = () => {
		if (timer.current) clearTimeout(timer.current);
		timer.current = null;
	};
	const openNow = () => {
		cancelTimer();
		setOpen(true);
	};
	const openSoon = () => {
		cancelTimer();
		timer.current = setTimeout(() => setOpen(true), OPEN_DELAY_MS);
	};
	const closeSoon = () => {
		cancelTimer();
		timer.current = setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
	};
	return (
		<Popover
			open={open}
			onOpenChange={(value) => {
				cancelTimer();
				setOpen(value);
			}}
		>
			<Box as="section" className="flex items-center gap-3 px-4 py-2.5 max-md:px-3">
				<PopoverTrigger asChild>
					<button
						type="button"
						className="-mx-2 flex min-w-0 items-center gap-3 rounded-md px-2 py-0.5 text-left outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
						onPointerEnter={(event) => event.pointerType === "mouse" && openSoon()}
						onPointerLeave={(event) => event.pointerType === "mouse" && closeSoon()}
						onFocus={(event) =>
							!phone && event.currentTarget.matches(":focus-visible") && openNow()
						}
						onBlur={() => !phone && closeSoon()}
						onClick={(event) => {
							event.preventDefault();
							cancelTimer();
							setOpen((value) => (phone ? !value : true));
						}}
					>
						<h2 className="text-sm font-semibold">Kommende arrangementer</h2>
						<span className="text-muted-foreground">{data.events.length}</span>
						{data.alerts.length > 0 && (
							<span className="text-warning-surface-foreground">{data.alerts.length} varsel</span>
						)}
					</button>
				</PopoverTrigger>
				{showReveal && (
					<Button type="button" variant="link" size="inline" className="ml-auto" onClick={onReveal}>
						Vis
					</Button>
				)}
			</Box>
			<PopoverContent
				align="start"
				sideOffset={6}
				className="w-[min(860px,calc(100vw-1.5rem))] p-0"
				onOpenAutoFocus={(event) => event.preventDefault()}
				onCloseAutoFocus={(event) => event.preventDefault()}
				onPointerEnter={openNow}
				onPointerLeave={closeSoon}
			>
				{narrow ? (
					<EventList data={data} actions={false} />
				) : (
					<EventTable data={data} now={now} actions={false} />
				)}
			</PopoverContent>
		</Popover>
	);
}

export function LiveStrip({
	expanded,
	collapsible,
}: Readonly<{ expanded: boolean; collapsible: boolean }>) {
	const { minute: now, params } = useInsight();
	const phone = useIsPhone();
	const narrow = useMediaQuery(NARROW_QUERY);
	const data = useStableQuery(api.engagement.queries.upcoming, { now });
	const [logTarget, setLogTarget] = useState<{ eventId: Id<"events">; title: string } | null>(null);

	if (!data) {
		return (
			<Box tone="plain" className="p-4" aria-busy>
				<Skeleton className="h-4 w-48" />
			</Box>
		);
	}
	if (data.events.length === 0) return null;

	if (!expanded) {
		return (
			<CollapsedStrip
				data={data}
				now={now}
				phone={phone}
				narrow={narrow}
				showReveal={collapsible}
				onReveal={() => params.update({ live: "1" })}
			/>
		);
	}

	return (
		<>
			<InsightPanel
				title="Kommende arrangementer"
				alwaysShowControls
				legend={
					narrow
						? undefined
						: [
								{ name: "Påmeldte", color: PRIMARY_SERIES_COLOR, mark: "line" },
								{ name: "Typisk for produktet", color: MUTED_SERIES_COLOR, mark: "dashed" },
							]
				}
				controls={
					<Button
						type="button"
						variant="link"
						size="inline"
						onClick={() => params.update({ live: "0" })}
					>
						Skjul
					</Button>
				}
			>
				{narrow ? (
					<EventList data={data} actions onShowLog={setLogTarget} />
				) : (
					<EventTable data={data} now={now} actions onShowLog={setLogTarget} />
				)}
			</InsightPanel>
			{logTarget && (
				<UnregisterLogDialog
					eventId={logTarget.eventId}
					title={logTarget.title}
					open
					onOpenChange={(open) => {
						if (!open) setLogTarget(null);
					}}
				/>
			)}
		</>
	);
}
