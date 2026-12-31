"use client";

import { api } from "@workspace/backend/convex/api";
import {
	channelQuestionKey,
	type FeedbackReport,
	type RegistrantStatistics,
	type ReportQuestion,
	type ReportTextAnswer,
	reportAccessDeniedMessage,
} from "@workspace/shared/feedback/report";
import { pluralize } from "@workspace/shared/utils";
import { type AnswerControls, AnswerList } from "@workspace/ui/components/feedback/answer-list";
import DegreeTable from "@workspace/ui/components/feedback/degree-table";
import { Fold } from "@workspace/ui/components/fold";
import { Note } from "@workspace/ui/components/note";
import { ResultBars } from "@workspace/ui/components/result-bars";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import {
	buildQuestionResults,
	buildQuestionRow,
	groupAnswers,
	summarizeStudies,
} from "@workspace/ui/lib/report-rows";
import { type Preloaded, useMutation, usePreloadedQuery, useQuery } from "convex/react";
import {
	Building2,
	CircleHelp,
	GraduationCap,
	Handshake,
	ListChecks,
	Lock,
	type LucideIcon,
	Megaphone,
	MessageCircle,
	Star,
	Target,
} from "lucide-react";
import { toast } from "sonner";
import { useEventTracking } from "@/components/events/use-event-tracking";
import { CreateReportNowButton } from "../create-report-now-button";
import {
	type FeedbackDelivery,
	FeedbackDeliveryNotes,
	formatDeliverySchedule,
} from "../feedback-delivery-status";
import { REPORT_STATUS_LABELS } from "../status-labels";
import { ReportMenu } from "./report-menu";
import { ReportRow } from "./report-row";
import { REPORT_LAYOUT, ReportRowsSkeleton } from "./report-skeleton";
import { SendReportButton } from "./send-report-button";
import { type PreparedReport, type ReportState, useEventReport } from "./use-event-report";

type Track = ReturnType<typeof useEventTracking>;

const QUESTION_ICONS = new Map<string, LucideIcon>([
	["impression", Building2],
	["expectation", Target],
	["want_to_work", Handshake],
	[channelQuestionKey, Megaphone],
]);
const TYPE_ICONS: Record<ReportQuestion["type"], LucideIcon> = {
	rating: Star,
	yesNo: CircleHelp,
	options: ListChecks,
	text: MessageCircle,
};

const isScaleQuestion = ({ type }: ReportQuestion) => type === "rating" || type === "yesNo";
const isOptionsQuestion = ({ type }: ReportQuestion) => type === "options";

function countResponses(state: ReportState) {
	if ("report" in state) return state.report.totalResponses;
	return state.kind === "none" ? 0 : null;
}

function buildTitle(delivery: FeedbackDelivery, responses: number | null) {
	if (delivery && delivery.invited > 0)
		return `${delivery.responded} av ${delivery.invited} svarte`;
	if (responses === null) return "Rapport";
	return responses > 0 ? pluralize(responses, "svar", "svar") : "Ingen svar";
}

function findNote(delivery: FeedbackDelivery, state: ReportState) {
	if (state.kind === "review" && state.report.status === "revoked")
		return REPORT_STATUS_LABELS.revoked;
	return delivery && delivery.status !== "closed" ? formatDeliverySchedule(delivery) : null;
}

function QuestionRow({ question, track }: Readonly<{ question: ReportQuestion; track: Track }>) {
	const row = buildQuestionRow(question);
	return (
		<ReportRow
			icon={QUESTION_ICONS.get(question.key) ?? TYPE_ICONS[question.type]}
			row={row}
			onOpen={() => track("report_row_opened", { row: question.type })}
		>
			{row.name !== question.label && (
				<p className="text-sm text-muted-foreground">{question.label}</p>
			)}
			<ResultBars results={buildQuestionResults(question)} />
		</ReportRow>
	);
}

function TextAnswersRow({
	report,
	answers,
	controls,
	track,
}: Readonly<{
	report: FeedbackReport;
	answers: readonly ReportTextAnswer[];
	controls?: AnswerControls;
	track: Track;
}>) {
	const groups = groupAnswers(report.questions, answers);
	if (groups.length === 0) return null;
	const hidden = answers.filter(({ visible }) => !visible).length;
	return (
		<ReportRow
			icon={MessageCircle}
			row={{ name: "Kommentarer", value: String(answers.length), segments: [] }}
			preview={hidden > 0 ? `${hidden} skjult` : groups[0]?.answers[0]?.text}
			onOpen={() => track("report_row_opened", { row: "text" })}
		>
			<AnswerList groups={groups} controls={controls} />
		</ReportRow>
	);
}

function ReviewedAnswersRow({
	report,
	answers,
	track,
}: Readonly<{ report: PreparedReport; answers: ReportTextAnswer[]; track: Track }>) {
	const setVisibility = useMutation(api.feedback.reports.mutations.setAnswerVisibility);
	const { isPending, run } = useAsyncAction((message) => toast.error(message));
	return (
		<TextAnswersRow
			report={report}
			answers={answers}
			track={track}
			controls={{
				isLocked: isPending || report.status === "approved",
				onToggle: ({ id, visible }) =>
					void run(
						() =>
							setVisibility({
								reportId: report._id,
								revision: report.revision,
								answerId: id as Parameters<typeof setVisibility>[0]["answerId"],
								visible: !visible,
							}),
						() => track("report_answer_toggled", { isVisible: !visible }),
						"Kunne ikke lagre endringen. Prøv igjen.",
					),
			}}
		/>
	);
}

function StudiesRow({
	registrants,
	track,
}: Readonly<{ registrants: RegistrantStatistics; track: Track }>) {
	const studies = summarizeStudies(registrants);
	if (!studies) return null;
	return (
		<ReportRow
			icon={GraduationCap}
			row={studies.row}
			onOpen={() => track("report_row_opened", { row: "studies" })}
		>
			<div className="grid gap-8 sm:grid-cols-2">
				<ResultBars results={studies.degrees} />
				<ResultBars results={studies.programs} />
			</div>
			<Fold variant="inline" title="Årstrinn">
				<DegreeTable registrants={registrants} />
			</Fold>
		</ReportRow>
	);
}

function ReportRows({
	state,
	registrants,
	track,
}: Readonly<{ state: ReportState; registrants: RegistrantStatistics; track: Track }>) {
	if (state.kind === "loading") return <ReportRowsSkeleton />;
	const report = "report" in state && state.report.totalResponses > 0 ? state.report : null;
	return (
		<ul>
			{report?.questions.filter(isScaleQuestion).map((question) => (
				<QuestionRow key={question.key} question={question} track={track} />
			))}
			{report && state.kind === "review" && (
				<ReviewedAnswersRow report={state.report} answers={state.answers} track={track} />
			)}
			{report && (state.kind === "live" || state.kind === "closed") && (
				<TextAnswersRow report={report} answers={state.answers} track={track} />
			)}
			<StudiesRow
				registrants={"report" in state ? (state.report.registrants ?? registrants) : registrants}
				track={track}
			/>
			{report?.questions.filter(isOptionsQuestion).map((question) => (
				<QuestionRow key={question.key} question={question} track={track} />
			))}
		</ul>
	);
}

export function EventReport({
	preloadedEvent,
	registrants,
}: Readonly<{
	preloadedEvent: Preloaded<typeof api.events.queries.getEvent>;
	registrants: RegistrantStatistics;
}>) {
	const event = usePreloadedQuery(preloadedEvent);
	const eventId = event._id;
	const isArchived = event.importedTurnout !== undefined;
	const state = useEventReport(eventId);
	const delivery = useQuery(api.feedback.delivery.status.getEventFeedbackDelivery, { eventId });
	const track = useEventTracking(eventId);
	const note = findNote(delivery, state);
	const isTitleKnown = delivery !== undefined && (delivery !== null || state.kind !== "loading");
	return (
		<div className={REPORT_LAYOUT}>
			<header className="flex items-start justify-between gap-4">
				<div className="grid min-w-0 gap-1">
					{isTitleKnown ? (
						<Heading className="leading-9 max-sm:text-xl max-sm:leading-11">
							{buildTitle(delivery, countResponses(state))}
						</Heading>
					) : (
						<Skeleton className="h-9 w-56 max-w-full" />
					)}
					{note && <p className="text-sm text-muted-foreground">{note}</p>}
				</div>
				<div className="flex shrink-0 items-center gap-1">
					<ReportMenu
						eventId={eventId}
						state={state}
						delivery={delivery}
						registrants={registrants}
						isArchived={isArchived}
						track={track}
					/>
					{delivery?.status === "open" && delivery.responded > 0 && (
						<CreateReportNowButton
							eventId={eventId}
							onClosed={() => track("report_closed_early")}
						/>
					)}
					{state.kind === "review" && <SendReportButton report={state.report} track={track} />}
				</div>
			</header>
			{delivery && <FeedbackDeliveryNotes delivery={delivery} />}
			{state.kind === "denied" && (
				<Note tone="neutral" icon={<Lock aria-hidden className="mt-0.5 size-4 shrink-0" />}>
					{reportAccessDeniedMessage}
				</Note>
			)}
			{state.kind === "building" && <output>Klargjør rapport …</output>}
			{state.kind === "failed" && (
				<p role="alert">Kunne ikke klargjøre rapporten. Last siden på nytt for å prøve igjen.</p>
			)}
			<ReportRows state={state} registrants={registrants} track={track} />
		</div>
	);
}
