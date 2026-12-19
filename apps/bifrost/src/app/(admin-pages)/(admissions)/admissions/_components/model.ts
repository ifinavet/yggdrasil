import type { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { formatOsloDate, osloToday } from "@workspace/shared/time";
import type { FunctionReturnType } from "convex/server";
import { addDays, parseISO } from "date-fns";

export { ADMISSION_SCHEDULING_DEFAULTS as defaults, roomUrl } from "@workspace/shared/admissions";

export type Overview = NonNullable<FunctionReturnType<typeof api.admissions.queries.adminOverview>>;
export type Candidate = Overview["candidates"][number];
export type Interviewer = Overview["interviewers"][number];
export type Interview = Doc<"admissionInterviews">;
export type Settings = Doc<"admissionPeriods">;
export type Decision = Candidate["decision"];
export const mailSubjects = {
	offer: "Tilbud",
	rejection: "Avslag",
	cancelled: "Avlysning",
	interview_invite: "Intervju",
	reminder_3d: "Påminnelse tre dager før",
	reminder_1d: "Påminnelse dagen før",
};
export const offerLabels = {
	none: "",
	pending: "Venter på svar",
	accepted: "Takket ja",
	declined: "Takket nei",
	expired: "Svarfristen er ute",
};
export const decisions = ["pending", "shortlist", "accepted", "rejected"] as const;
export { decisionLocked } from "@workspace/shared/admissions";
export const decisionLabels: Record<Decision, string> = {
	pending: "Til vurdering",
	shortlist: "Videre",
	accepted: "Tatt opp",
	rejected: "Avslått",
};
export { minutesToClock as clock } from "@workspace/shared/time";
export function dateLabel(day: string) {
	return formatOsloDate(new Date(`${day}T12:00:00Z`).getTime(), "EEE d. MMM");
}

export function firstSelectableDays(
	dates: Readonly<{ applicationStart: string; applicationEnd: string; interviewStart: string }>,
	today: Date,
) {
	const first = parseISO(osloToday(today.getTime()));
	const day = (value: string) => (value ? parseISO(value) : first);
	return {
		applicationStart: first,
		applicationEnd: day(dates.applicationStart),
		interviewStart: dates.applicationEnd ? addDays(parseISO(dates.applicationEnd), 1) : first,
		interviewEnd: day(dates.interviewStart),
	};
}

export function watchInterviewStarts(
	interviews: readonly Pick<Interview, "startAt">[],
	refresh: () => void,
	renderedAt = Date.now(),
) {
	let timer: ReturnType<typeof setTimeout>;
	function schedule(after: number) {
		const next = Math.min(...interviews.map((row) => row.startAt).filter((start) => start > after));
		if (!Number.isFinite(next)) return;
		timer = setTimeout(
			() => {
				const now = Date.now();
				if (now >= next) refresh();
				schedule(now);
			},
			Math.min(next - Date.now(), 2_147_483_647),
		);
	}
	schedule(renderedAt);
	return () => clearTimeout(timer);
}

export function missingInterview(candidate: Candidate) {
	if (candidate.interviewStatus === "cancelled")
		return {
			label: "Avlyst",
			description: "Intervjuet er avlyst. Avtal ny tid med kandidaten først.",
		};
	if (!candidate.availability.length)
		return {
			label: "Mangler tilgjengelighet",
			description: "Kandidaten har ikke oppgitt tilgjengelighet.",
		};
	return { label: "Ikke tildelt", description: "Kandidaten har ikke fått en intervjutid ennå." };
}

export function publicationLabel(
	interview: { _id: string; revision: number; publishedAt?: number },
	jobs: readonly { kind: string; interviewId?: string; revision?: number; state: string }[],
) {
	const job = jobs.find(
		(row) =>
			row.kind === "publish" &&
			row.interviewId === interview._id &&
			row.revision === interview.revision,
	);
	if (job) return job.state === "failed" ? "Utsending feilet" : "Sender invitasjon";
	return interview.publishedAt === undefined ? "Utkast" : "Publisert";
}

export function decisionDelivery(
	row: { _id: string; decisionRevision: number; decisionQueuedAt?: number },
	jobs: readonly { kind: string; applicationId?: string; revision?: number; state: string }[],
) {
	if (row.decisionQueuedAt === undefined) return "draft";
	const failed = jobs.some(
		(job) =>
			job.kind === "send_decision" &&
			job.applicationId === row._id &&
			job.revision === row.decisionRevision &&
			job.state === "failed",
	);
	return failed ? "failed" : "queued";
}
