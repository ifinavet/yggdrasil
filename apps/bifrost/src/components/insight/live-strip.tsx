"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { PRIMARY_SERIES_COLOR } from "@/components/common/chart-colors";
import { useStableQuery } from "@/hooks/use-stable-query";
import {
	type EngagementAlert,
	opensLabel,
	type UpcomingEvent,
} from "../engagement/engagement-format";
import { UnregisterLogDialog } from "../engagement/unregister-log-dialog";
import { useInsight } from "./insight-context";
import { InsightPanel } from "./insight-panel";
import { TipMuted, TipSwatch, useTip } from "./tooltip";
import { useIsPhone } from "./use-insight-params";

const CURVE_WIDTH = 150;
const CURVE_HEIGHT = 30;

function PaceCurve({ event, now }: Readonly<{ event: UpcomingEvent; now: number }>) {
	const curve = useQuery(api.engagement.queries.paceCurve, { eventId: event._id, now });
	const tip = useTip();
	if (!curve || event.status.kind === "notOpen") return <div className="h-7.5 w-37.5" />;
	const limit = Math.max(1, curve.limit);
	const x = (progress: number) => 3 + progress * (CURVE_WIDTH - 6);
	const y = (count: number) => CURVE_HEIGHT - 3 - Math.min(1, count / limit) * (CURVE_HEIGHT - 6);
	const path = (points: readonly { progress: number; count: number | null }[]) =>
		points
			.filter((point): point is { progress: number; count: number } => point.count !== null)
			.map((point, index) => `${index ? "L" : "M"}${x(point.progress)},${y(point.count)}`)
			.join("");
	const actual = curve.points.map((point) => ({ progress: point.progress, count: point.actual }));
	const typical = curve.points.map((point) => ({
		progress: point.progress,
		count: point.expected,
	}));
	return (
		<svg
			viewBox={`0 0 ${CURVE_WIDTH} ${CURVE_HEIGHT}`}
			width={CURVE_WIDTH}
			height={CURVE_HEIGHT}
			role="img"
			aria-label="Påmeldingsforløp"
			className="outline-none"
			{...tip(
				<div>
					<b className="font-semibold">Påmeldte nå: {curve.registered}</b>
					<div>
						<TipSwatch color={PRIMARY_SERIES_COLOR} />
						Dette arrangementet
					</div>
					{curve.baselineSize > 0 && curve.typical !== null && (
						<TipMuted>
							- - Typisk for samme produkt og størrelse: {curve.typical}, fra {curve.baselineSize}{" "}
							arrangementer
						</TipMuted>
					)}
				</div>,
			)}
		>
			<title>Påmeldingsforløp</title>
			<path
				d={path(typical)}
				fill="none"
				stroke="var(--muted-foreground)"
				strokeWidth="1.6"
				strokeDasharray="4 3"
			/>
			<path d={path(actual)} fill="none" stroke={PRIMARY_SERIES_COLOR} strokeWidth="2" />
			<circle cx={x(curve.progress)} cy={y(curve.registered)} r="3" fill={PRIMARY_SERIES_COLOR} />
		</svg>
	);
}

const ALERT_WORDS: Record<EngagementAlert["rule"], string> = {
	unregisterWave: "Avmeldingsbølge",
	noRegistrations: "Ingen påmeldinger",
};

function alertWord(alert: EngagementAlert) {
	return ALERT_WORDS[alert.rule];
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

export function LiveStrip({ expanded }: Readonly<{ expanded: boolean }>) {
	const { minute: now, params } = useInsight();
	const phone = useIsPhone();
	const tip = useTip();
	const data = useStableQuery(api.engagement.queries.upcoming, { now });
	const dismissAlert = useMutation(api.engagement.alerts.dismissAlert);
	const [logTarget, setLogTarget] = useState<{ eventId: Id<"events">; title: string } | null>(null);

	if (!data) {
		return (
			<div className="rounded-lg border p-4" aria-busy>
				<Skeleton className="h-4 w-48" />
			</div>
		);
	}
	if (data.events.length === 0) return null;
	const alerts = new Map<Id<"events">, EngagementAlert>(
		data.alerts.map((alert) => [alert.eventId, alert]),
	);

	if (!expanded) {
		return (
			<section className="bg-card flex items-center gap-3 rounded-lg border px-4 py-2.5">
				<h2 className="text-sm font-semibold">Kommende arrangementer</h2>
				<span className="text-muted-foreground">{data.events.length}</span>
				{data.alerts.length > 0 && (
					<span className="text-warning-surface-foreground">{data.alerts.length} varsel</span>
				)}
				<button
					type="button"
					className="text-primary ml-auto hover:underline"
					onClick={() => params.update({ live: "1" })}
				>
					Vis
				</button>
			</section>
		);
	}

	return (
		<>
			<InsightPanel
				title="Kommende arrangementer"
				keepActs
				acts={
					<button
						type="button"
						className="text-primary hover:underline"
						onClick={() => params.update({ live: "0" })}
					>
						Skjul
					</button>
				}
			>
				<div className="overflow-x-auto">
					<table className="w-full border-collapse">
						<tbody>
							{data.events.map((event) => {
								const alert = alerts.get(event._id);
								return (
									<tr key={event._id} className="group/row hover:bg-muted border-b last:border-b-0">
										<td className="text-muted-foreground w-20 px-4 py-2 whitespace-nowrap max-md:w-18 max-md:px-2">
											{formatOsloDate(event.eventStart, DATE_PATTERNS.shortDate)}
										</td>
										<td className="px-4 py-2 max-md:px-2">
											{titleWithCompany(event)}
											{phone && alert && (
												<div className="text-warning-surface-foreground text-[13px]">
													{alertWord(alert)}
												</div>
											)}
										</td>
										{!phone && (
											<td className="w-42.5 px-4 py-2">
												<PaceCurve event={event} now={now} />
											</td>
										)}
										<td className="w-24 px-4 py-2 text-right whitespace-nowrap tabular-nums max-md:w-20 max-md:px-2 max-md:whitespace-normal">
											<Seats event={event} />
										</td>
										{!phone && (
											<td className="w-82.5 px-4 py-2">
												{alert && (
													<span className="inline-flex items-center gap-3">
														<span
															className="text-warning-surface-foreground outline-none"
															{...tip(
																<div>
																	<b className="font-semibold">{alertWord(alert)}</b>
																	<div>{alertDetail(alert, event)}</div>
																</div>,
															)}
														>
															{alertWord(alert)}
														</span>
														<span className="inline-flex gap-3 group-focus-within/row:opacity-100 group-hover/row:opacity-100 [@media(hover:hover)]:opacity-0">
															{alert.rule === "unregisterWave" && (
																<button
																	type="button"
																	className="text-primary hover:underline"
																	onClick={() =>
																		setLogTarget({
																			eventId: event._id,
																			title: titleWithCompany(event),
																		})
																	}
																>
																	Se avmeldinger
																</button>
															)}
															<button
																type="button"
																className="text-primary hover:underline"
																onClick={() => void dismissAlert({ alertId: alert._id })}
															>
																Avvis
															</button>
														</span>
													</span>
												)}
											</td>
										)}
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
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
