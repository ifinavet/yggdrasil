import type { api } from "@workspace/backend/convex/api";
import {
	type ChecklistStep,
	getCompletedSteps,
	getPhaseDueDates,
	hasEventText,
} from "@workspace/shared/events/checklist";
import {
	DATE_PATTERNS,
	DAY_MS,
	EVENT_PLANNING,
	formatOsloDate,
	getEventPlanningTime,
	getFeedbackOpening,
	getFeedbackRoundTime,
	getOsloDay,
	REMINDER_DAYS,
} from "@workspace/shared/time";
import { formatList, pluralize } from "@workspace/shared/utils";
import type { FunctionReturnType } from "convex/server";

type EventData = FunctionReturnType<typeof api.events.queries.getEvent>;
type PlanningData = FunctionReturnType<typeof api.events.planning.admin.get>;
type ReminderData = FunctionReturnType<typeof api.events.reminders.queries.getEventReminders>;
type DeliveryData = FunctionReturnType<
	typeof api.feedback.delivery.status.getEventFeedbackDelivery
>;
type SummaryData = FunctionReturnType<typeof api.events.summary.get>;

export type StepKind = "done" | "missing" | "manual" | "automatic" | "advice" | "day" | "skipped";
export type StepField = "title" | "teaser" | "description" | "location";
export type StepAction =
	| {
			id: "prepare" | "review" | "delivery" | "reminder" | "retry" | "registrations" | "report";
			label: string;
	  }
	| { id: "fill"; field: StepField; label: string };
export type StepNote = { kind: "error" | "automatic"; text: string };
export type EventStep = {
	id:
		| "contact"
		| "answers"
		| "registration"
		| "location"
		| "reminder"
		| "preparations"
		| "attendance"
		| "form"
		| "report";
	kind: StepKind;
	title: string;
	at?: number;
	tasks?: ChecklistStep[];
	notes?: StepNote[];
	actions?: StepAction[];
};

export type StepSource = {
	event: Pick<
		EventData,
		| "title"
		| "teaser"
		| "description"
		| "location"
		| "eventStart"
		| "registrationOpens"
		| "published"
		| "externalEvent"
		| "completedChecklistSteps"
	>;
	planning: {
		planning: Pick<
			NonNullable<PlanningData["planning"]>,
			"status" | "sentAt" | "resolvedAt" | "error"
		> | null;
		submission: Pick<
			NonNullable<PlanningData["submission"]>,
			"status" | "confirmedAt" | "decidedAt"
		> | null;
		emails: Pick<PlanningData["emails"][number], "error" | "resolvedAt">[];
		awaitingConfirmation: boolean;
		slackErrors: string[];
	} | null;
	reminder: Omit<ReminderData, "info">;
	delivery: Pick<NonNullable<DeliveryData>, "status" | "opensAt" | "closesAt" | "failure"> | null;
	summary: Pick<SummaryData, "registered" | "missingAttendance"> & {
		report: Pick<NonNullable<SummaryData["report"]>, "status"> | null;
	};
	now: number;
};

const URGENT_MS = 7 * DAY_MS;
const LOCATION_DAYS = 7;

const formatDay = (at: number) => formatOsloDate(at, DATE_PATTERNS.shortDate);
const formatTime = (at: number) => formatOsloDate(at, DATE_PATTERNS.time);
const createAutomaticNote = (text: string): StepNote => ({ kind: "automatic", text });

export function formatStepDate(at: number, now: number) {
	const days = Math.round((Date.parse(getOsloDay(at)) - Date.parse(getOsloDay(now))) / DAY_MS);
	const distance = pluralize(Math.abs(days), "dag", "dager");
	let relative = days > 0 ? `om ${distance}` : `for ${distance} siden`;
	if (days === 0) relative = "i dag";
	if (days === 1) relative = "i morgen";
	return `${formatDay(at)} (uke ${formatOsloDate(at, "I")}), ${relative}`;
}

export const isEventHeld = ({ event, now }: Pick<StepSource, "event" | "now">) =>
	now >= event.eventStart;

function listPlanningErrors({ planning }: StepSource) {
	if (!planning) return [];
	const emailErrors = planning.emails.map(({ error, resolvedAt }) => !resolvedAt && error);
	const errors = [planning.planning?.error, ...emailErrors, ...planning.slackErrors];
	return [...new Set(errors.filter((error): error is string => Boolean(error)))];
}

function buildContactStep(source: StepSource): EventStep {
	const { event, planning, now } = source;
	const isHeld = isEventHeld(source);
	const status = planning?.planning?.status;
	const errors = listPlanningErrors(source);
	const dueAt = getPhaseDueDates(event).planning;
	const verb = isHeld ? "ble" : "er";
	const actions: StepAction[] = [];
	if (planning && !isHeld && (!status || status === "preparing"))
		actions.push({ id: "prepare", label: "Klargjør første kontakt" });
	if (planning) actions.push({ id: "delivery", label: "Levering og oppfølging" });
	const getState = (): Pick<EventStep, "kind" | "title" | "at"> => {
		const at = planning?.planning?.sentAt ?? dueAt;
		if (errors.length > 0) return { kind: "missing", title: "Oppfølging nødvendig", at };
		if (status === "invited") return { kind: "done", title: `Bedriften ${verb} invitert`, at };
		if (status === "manual")
			return {
				kind: "done",
				title: `Bedriften ${verb} fulgt opp`,
				at: planning?.planning?.resolvedAt ?? at,
			};
		if (event.completedChecklistSteps?.includes("company-contact"))
			return { kind: "done", title: `Bedriften ${verb} kontaktet`, at };
		const title = planning && !isHeld ? "Inviter bedriften" : "Kontakt bedriften";
		if (isHeld) return { kind: "skipped", title, at };
		return { kind: now >= dueAt ? "missing" : "manual", title, at };
	};
	return {
		id: "contact",
		...getState(),
		tasks: ["company-contact", "format"],
		notes: errors.map((text) => ({ kind: "error", text })),
		actions,
	};
}

function buildAnswersStep(source: StepSource): EventStep | null {
	const { planning } = source;
	const submission = planning?.submission;
	if (!submission && planning?.planning?.status !== "invited") return null;
	const isHeld = isEventHeld(source);
	if (submission?.status === "approved")
		return {
			id: "answers",
			kind: "done",
			title: `Svarene ${isHeld ? "ble" : "er"} publisert`,
			at: submission.decidedAt,
		};
	if (isHeld) return { id: "answers", kind: "skipped", title: "Svarene ble ikke publisert" };
	if (submission?.status === "ready")
		return {
			id: "answers",
			kind: "missing",
			title: "Se over svarene",
			at: submission.confirmedAt,
			notes: [createAutomaticNote("Nettsiden er ikke endret ennå")],
			actions: [{ id: "review", label: "Gjennomgå og publiser" }],
		};
	return {
		id: "answers",
		kind: "automatic",
		title: "Venter på bedriften",
		notes: [
			createAutomaticNote(
				planning?.awaitingConfirmation
					? "Bedriften må bekrefte e-posten"
					: "Bedriften har ikke svart ennå",
			),
		],
	};
}

const TEXT_FIELDS = ["title", "teaser", "description"] as const;

function buildRegistrationStep(source: StepSource): EventStep & { at: number } {
	const { event, now } = source;
	const at = event.registrationOpens;
	const step = {
		id: "registration",
		at,
		tasks: ["description", "promotion", "helpers"],
	} satisfies Partial<EventStep>;
	const isHeld = isEventHeld(source);
	const missingField = TEXT_FIELDS.find((field) => !hasEventText(event[field]));
	const openKind = now >= at - URGENT_MS ? "missing" : "manual";
	if (missingField && !isHeld)
		return {
			...step,
			kind: openKind,
			title: "Tekst mangler",
			actions: [{ id: "fill", field: missingField, label: "Fyll inn teksten" }],
		};
	if (!event.published)
		return isHeld
			? { ...step, kind: "skipped", title: "Arrangementet ble ikke publisert" }
			: { ...step, kind: openKind, title: "Publiser arrangementet" };
	if (now >= at) return { ...step, kind: "done", title: "Påmeldingen åpnet" };
	return {
		...step,
		kind: "automatic",
		title: "Påmeldingen åpner",
		notes: [createAutomaticNote(`Åpner kl. ${formatTime(at)}`)],
	};
}

function buildLocationStep(source: StepSource): EventStep & { at: number } {
	const { event, now } = source;
	const at = getEventPlanningTime(event.eventStart, LOCATION_DAYS);
	const step = { id: "location", at, tasks: ["room"] } satisfies Partial<EventStep>;
	const isHeld = isEventHeld(source);
	if (hasEventText(event.location))
		return { ...step, kind: "done", title: `Stedet ${isHeld ? "ble" : "er"} satt` };
	if (isHeld) return { ...step, kind: "skipped", title: "Stedet ble ikke satt" };
	return {
		...step,
		kind: now >= at - URGENT_MS ? "missing" : "manual",
		title: "Sted mangler",
		actions: [{ id: "fill", field: "location", label: "Fyll inn sted" }],
	};
}

function buildReminderStep(source: StepSource): EventStep & { at: number } {
	const { event, reminder, now } = source;
	const dueAt = getEventPlanningTime(event.eventStart, EVENT_PLANNING.reminderReviewDaysBefore);
	const step = { id: "reminder", at: dueAt } as const;
	const { approvedAt, approvedBy, delivered, sendable } = reminder;
	const isHeld = isEventHeld(source);
	if (approvedAt !== null) {
		const approver = approvedBy ? ` av ${approvedBy}` : "";
		const edit: StepAction = { id: "reminder", label: "Endre informasjonen" };
		return {
			...step,
			at: approvedAt,
			kind: delivered ? "done" : "missing",
			title: delivered ? `Påminnelsen ${isHeld ? "ble" : "er"} sendt` : "Påminnelsen er på vei ut",
			notes: [createAutomaticNote(`Sendt kl. ${formatTime(approvedAt)}${approver}`)],
			actions: !delivered && sendable ? [{ id: "retry", label: "Prøv igjen" }, edit] : [edit],
		};
	}
	if (isHeld) return { ...step, kind: "skipped", title: "Påminnelsen ble ikke sendt" };
	return {
		...step,
		kind: sendable && now >= dueAt ? "missing" : "manual",
		title: "Send påminnelsen",
		notes: [
			createAutomaticNote(
				sendable
					? "Legg inn tilleggsinformasjon og send mailen til de påmeldte"
					: "Kan sendes når arrangementet er publisert",
			),
		],
		actions: sendable ? [{ id: "reminder", label: "Send påminnelsen" }] : [],
	};
}

function buildPreparationsStep({ event }: StepSource): EventStep & { at: number } {
	const completedTasks = getCompletedSteps(event);
	const tasks: ChecklistStep[] = ["food", "practical", "supplies"];
	return {
		id: "preparations",
		kind: tasks.every((task) => completedTasks.has(task)) ? "done" : "advice",
		title: "Siste avklaringer",
		at: getPhaseDueDates(event).preparation,
		tasks,
	};
}

function buildAttendanceStep(source: StepSource): EventStep {
	const { event, summary } = source;
	const isHeld = isEventHeld(source);
	const step = {
		id: "attendance",
		at: event.eventStart,
		tasks: ["welcome", "attendance", "feedback-reminder"],
	} satisfies Partial<EventStep>;
	if (event.externalEvent)
		return { ...step, kind: isHeld ? "done" : "day", title: "Arrangementsdagen" };
	const isRecorded = isHeld && summary.registered > 0 && summary.missingAttendance === 0;
	if (isRecorded) return { ...step, kind: "done", title: "Oppmøtet ble registrert" };
	const isMissing = isHeld && summary.missingAttendance > 0;
	return {
		...step,
		kind: isMissing ? "missing" : "day",
		title: "Registrer oppmøte",
		notes: isMissing
			? [{ kind: "error", text: `${summary.missingAttendance} mangler oppmøte` }]
			: [],
		actions: [{ id: "registrations", label: "Åpne Påmeldte" }],
	};
}

function buildFormStep({ event, delivery }: StepSource): EventStep {
	const opensAt = delivery?.opensAt ?? getFeedbackOpening(event.eventStart);
	const step = { id: "form", at: opensAt } as const;
	if (!delivery) return { ...step, kind: "skipped", title: "Skjema er ikke planlagt" };
	if (delivery.status === "cancelled")
		return {
			...step,
			kind: "missing",
			title: "Skjemaet ble ikke sendt",
			notes: delivery.failure ? [{ kind: "error", text: delivery.failure }] : [],
		};
	const rounds = formatList(
		REMINDER_DAYS.map((days) => formatDay(getFeedbackRoundTime(opensAt, days))),
	);
	const isScheduled = delivery.status === "scheduled";
	return {
		...step,
		kind: isScheduled ? "automatic" : "done",
		title: isScheduled ? "Skjema til de som møtte" : "Skjemaet ble sendt",
		notes: [
			createAutomaticNote(`${isScheduled ? "Sendes" : "Sendt"} kl. ${formatTime(opensAt)}`),
			createAutomaticNote(`Purringer ${rounds} til dem som ikke har svart`),
		],
	};
}

function buildReportStep({ event, delivery, summary }: StepSource): EventStep {
	const step = {
		id: "report",
		at: delivery?.closesAt ?? getPhaseDueDates(event).followup,
		tasks: ["expenses", "company-followup"],
	} satisfies Partial<EventStep>;
	const actions: StepAction[] = [{ id: "report", label: "Åpne rapporten" }];
	const approvalNote = createAutomaticNote("Bedriften får rapporten når den er godkjent");
	const status = summary.report?.status;
	if (status === "approved")
		return { ...step, kind: "done", title: "Rapporten ble godkjent", actions };
	if (status === "draft" || status === "revoked")
		return {
			...step,
			at: undefined,
			kind: "missing",
			title: "Godkjenn rapporten",
			notes: [approvalNote],
			actions,
		};
	if (!delivery || delivery.status === "cancelled") {
		const completed = getCompletedSteps(event);
		const isDone = step.tasks.every((task) => completed.has(task));
		return { ...step, kind: isDone ? "done" : "advice", title: "Etterarbeid" };
	}
	if (delivery.status === "closed")
		return { ...step, kind: "automatic", title: "Rapporten lages", notes: [approvalNote] };
	return { ...step, kind: "manual", title: "Godkjenn rapporten", notes: [approvalNote] };
}

export function buildEventSteps(source: StepSource): EventStep[] {
	const answersStep = buildAnswersStep(source);
	const datedSteps = [
		buildRegistrationStep(source),
		buildLocationStep(source),
		...(source.event.externalEvent ? [] : [buildReminderStep(source)]),
		...(isEventHeld(source) ? [] : [buildPreparationsStep(source)]),
	].sort((a, b) => a.at - b.at);
	return [
		buildContactStep(source),
		...(answersStep ? [answersStep] : []),
		...datedSteps,
		buildAttendanceStep(source),
		buildFormStep(source),
		buildReportStep(source),
	];
}
