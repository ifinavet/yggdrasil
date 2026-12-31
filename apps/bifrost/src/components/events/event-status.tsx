"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { formatRating } from "@workspace/shared/insight";
import { DATE_PATTERNS, formatOsloDate, getHourStart } from "@workspace/shared/time";
import { BarTrack } from "@workspace/ui/components/bar-track";
import { Button } from "@workspace/ui/components/button";
import { FeatureGate } from "@workspace/ui/components/feature-gate";
import { Fold } from "@workspace/ui/components/fold";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { cn } from "@workspace/ui/lib/utils";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Bot, FileText, UserCheck } from "lucide-react";
import Link from "next/link";
import type { ComponentProps } from "react";
import { useAssistant } from "@/components/assistant/assistant-provider";
import { MUTED_SERIES_COLOR } from "@/components/common/chart-colors";
import { IconLink } from "@/components/common/icon-link";
import { useMinute } from "@/hooks/use-minute";
import { SignupCurve } from "./signup-curve";
import type { EventData } from "./steps/event-steps-panel";
import { useEventTracking } from "./use-event-tracking";

type EventSummary = FunctionReturnType<typeof api.events.summary.get>;
type PreviousEvent = NonNullable<EventSummary["previous"]>;
type EventStatusProps = Readonly<{ event: EventData; isHeld: boolean }>;

const MAX_RATING = 5;
const BAR_HEIGHT = 6;

const calculateShare = (count: number, total: number) => (total > 0 ? count / total : 0);

function AskButton({
	eventId,
	question,
	isHeld,
}: Readonly<{ eventId: Id<"events">; question: string; isHeld: boolean }>) {
	const { ask, conversation } = useAssistant();
	const track = useEventTracking(eventId);
	return (
		<FeatureGate feature="assistant">
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={conversation.pending}
				onClick={() => {
					track("assistant_asked", { isHeld });
					ask(question);
				}}
			>
				<Bot aria-hidden />
				Hva sa studentene?
			</Button>
		</FeatureGate>
	);
}

function buildQuestion({ title, eventStart }: { title: string; eventStart: number }, goal: string) {
	const date = formatOsloDate(eventStart, DATE_PATTERNS.dayMonthYear);
	return `Hva syntes studentene om «${title}» ${date}, og hva bør vi gjøre bedre ${goal}?`;
}

function RegistrationsLink({
	eventId,
	...props
}: Readonly<{ eventId: Id<"events"> }> & Omit<ComponentProps<typeof Link>, "href" | "onClick">) {
	const track = useEventTracking(eventId);
	return (
		<Link
			href={`/events/${eventId}/registrations`}
			onClick={() => track("registrations_opened")}
			{...props}
		/>
	);
}

function SignupBar({ registered, limit }: Pick<EventSummary, "registered" | "limit">) {
	return (
		<>
			<span>
				<b className="font-semibold tabular-nums">
					{limit > 0 ? `${registered} av ${limit}` : registered}
				</b>{" "}
				påmeldt
			</span>
			<BarTrack width={calculateShare(registered, limit)} height={BAR_HEIGHT} />
		</>
	);
}

function Forecast({ count }: Readonly<{ count: number }>) {
	return (
		<p className="flex items-center gap-2 text-sm text-muted-foreground">
			<UserCheck aria-hidden className="size-4 shrink-0" />
			<span>
				Rundt <b className="font-semibold text-foreground tabular-nums">{count}</b> møter opp
			</span>
		</p>
	);
}

function EventSignups({
	eventId,
	summary: { registered, limit, showUpRate },
}: Readonly<{ eventId: Id<"events">; summary: EventSummary }>) {
	const now = getHourStart(useMinute());
	const curve = useQuery(api.engagement.queries.paceCurve, { eventId, now });
	if (curve === undefined) return <Skeleton className="h-10 xl:h-40" />;
	const hasCurve = curve !== null && curve.progress > 0 && limit > 0;
	return (
		<div className="grid gap-3">
			<RegistrationsLink
				eventId={eventId}
				className={cn(
					"grid content-center gap-1.5 rounded-md text-sm outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:min-h-11",
					hasCurve && "xl:hidden",
				)}
			>
				<SignupBar registered={registered} limit={limit} />
			</RegistrationsLink>
			{hasCurve && (
				<RegistrationsLink
					eventId={eventId}
					aria-label={`${registered} av ${limit} påmeldt`}
					className="rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-xl:hidden"
				>
					<SignupCurve curve={{ ...curve, registered, limit }} />
				</RegistrationsLink>
			)}
			{curve?.projected != null && showUpRate !== null && (
				<Forecast count={Math.round(curve.projected * showUpRate)} />
			)}
		</div>
	);
}

type Result = { label: string; value: string; share: number; previousShare?: number };
type Turnout = { registered: number; attended: number | null };

const calculateTurnout = (event: Turnout | null) =>
	event?.attended != null ? calculateShare(event.attended, event.registered) : undefined;

const calculateRatingShare = (rating: number | null | undefined) =>
	rating != null ? rating / MAX_RATING : undefined;

const buildCountResult = (label: string, count: number, total: number): Result => ({
	label,
	value: `${count} av ${total}`,
	share: calculateShare(count, total),
});

const buildRatingResult = (rating: number): Result => ({
	label: "Fornøydhet",
	value: `${formatRating(rating)} av ${MAX_RATING}`,
	share: rating / MAX_RATING,
});

function listResults(
	{ registered, attended, report, previous }: EventSummary,
	delivery: FunctionReturnType<typeof api.feedback.delivery.status.getEventFeedbackDelivery>,
): Result[] {
	const results: Result[] = [];
	if (attended !== null)
		results.push({
			...buildCountResult("Oppmøte", attended, registered),
			previousShare: calculateTurnout(previous),
		});
	if (delivery && delivery.invited > 0)
		results.push({
			...buildCountResult("Svar", delivery.responded, delivery.invited),
			previousShare: previous?.attended
				? calculateShare(previous.responses, previous.attended)
				: undefined,
		});
	if (report?.rating != null)
		results.push({
			...buildRatingResult(report.rating),
			previousShare: calculateRatingShare(previous?.rating),
		});
	return results;
}

function listPreviousResults({
	registered,
	attended,
	rating,
	workInterest,
	employmentAnswers,
}: PreviousEvent): Result[] {
	const results: Result[] = [];
	if (attended !== null) results.push(buildCountResult("Oppmøte", attended, registered));
	if (rating !== null) results.push(buildRatingResult(rating));
	if (employmentAnswers > 0)
		results.push(buildCountResult("Vil jobbe der", workInterest, employmentAnswers));
	return results;
}

function ResultBars({ results, color }: Readonly<{ results: readonly Result[]; color?: string }>) {
	return (
		<dl className="grid gap-4">
			{results.map(({ label, value, share, previousShare }) => (
				<div key={label} className="grid gap-2">
					<div className="flex items-baseline justify-between gap-2 text-sm">
						<dt className="text-muted-foreground">{label}</dt>
						<dd className="font-semibold tabular-nums">{value}</dd>
					</div>
					<BarTrack width={share} height={BAR_HEIGHT} marker={previousShare} color={color} />
				</div>
			))}
		</dl>
	);
}

function EventResults({
	eventId,
	summary,
}: Readonly<{ eventId: Id<"events">; summary: EventSummary }>) {
	const delivery = useQuery(api.feedback.delivery.status.getEventFeedbackDelivery, { eventId });
	if (delivery === undefined) return <Skeleton className="h-40" />;
	const results = listResults(summary, delivery);
	const hasMarkers = results.some(({ previousShare }) => previousShare !== undefined);
	if (results.length === 0) return null;
	return (
		<div className="grid gap-3">
			<ResultBars results={results} />
			{summary.previous && hasMarkers && (
				<Link
					href={`/events/${summary.previous.eventId}/report`}
					className="flex w-fit items-center gap-2 rounded-md text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-sm:min-h-11"
				>
					<span aria-hidden className="h-3 border-l-[1.5px] border-dashed border-foreground" />
					Forrige gang
				</Link>
			)}
		</div>
	);
}

export function EventStatus({ event, isHeld }: EventStatusProps) {
	const eventId = event._id;
	const summary = useQuery(api.events.summary.get, { eventId });
	if (event.externalEvent) return null;
	if (!summary) return <Skeleton className="h-10 xl:h-40" />;
	return isHeld ? (
		<EventResults eventId={eventId} summary={summary} />
	) : (
		<EventSignups eventId={eventId} summary={summary} />
	);
}

function PreviousDetails({
	eventId,
	previous,
}: Readonly<{ eventId: Id<"events">; previous: PreviousEvent }>) {
	return (
		<div className="grid justify-items-start gap-4">
			<div className="w-full">
				<ResultBars results={listPreviousResults(previous)} color={MUTED_SERIES_COLOR} />
			</div>
			{previous.hasWrittenAnswers && (
				<AskButton
					eventId={eventId}
					question={buildQuestion(previous, "denne gangen")}
					isHeld={false}
				/>
			)}
		</div>
	);
}

export function EventFeedback({ event, isHeld }: EventStatusProps) {
	const eventId = event._id;
	const summary = useQuery(api.events.summary.get, { eventId });
	if (isHeld)
		return summary?.report?.hasWrittenAnswers ? (
			<div>
				<AskButton eventId={eventId} question={buildQuestion(event, "neste gang")} isHeld />
			</div>
		) : null;
	const previous = summary?.previous;
	if (!previous) return null;
	const details = <PreviousDetails eventId={eventId} previous={previous} />;
	const reportLink = (
		<IconLink
			icon={FileText}
			label="Rapporten fra forrige gang"
			href={`/events/${previous.eventId}/report`}
		/>
	);
	return (
		<>
			<section aria-label="Forrige gang" className="grid gap-3 max-xl:hidden">
				<div className="flex items-center justify-between">
					<h2 className="text-sm font-semibold">Forrige gang</h2>
					{reportLink}
				</div>
				{details}
			</section>
			<Fold variant="inline" title="Forrige gang" className="xl:hidden">
				<div className="flex items-start gap-2 py-2">
					<div className="min-w-0 flex-1">{details}</div>
					{reportLink}
				</div>
			</Fold>
		</>
	);
}
