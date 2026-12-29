export * from "./availability";
export * from "./consent";
export * from "./scheduler";

export const ADMISSION_UNSURE_GROUP = "unsure" as const;

export const MAX_NOTE_LENGTH = 5000;
export const ADMISSIONS_GUIDE_STORAGE_KEY = "admissions-guide-seen";

export const ADMISSIONS_GUIDE_STEPS = [
	"calendars",
	"generate",
	"approve",
	"candidates",
	"selection",
	"send",
] as const;

export type AdmissionsGuideStep = (typeof ADMISSIONS_GUIDE_STEPS)[number];

export { buildRoomUrl } from "../constants/urls";

type DecisionState = {
	offerStatus: string;
	decisionSentAt?: number;
	decisionQueuedAt?: number;
};

export function isDecisionLocked(candidate: DecisionState) {
	return (
		candidate.decisionQueuedAt !== undefined ||
		(candidate.decisionSentAt !== undefined && candidate.offerStatus !== "expired") ||
		["pending", "accepted", "declined"].includes(candidate.offerStatus)
	);
}

export function closeCounts(
	applications: readonly (DecisionState & { decision: string })[],
	interviews: readonly { startAt: number }[],
	now: number,
) {
	return {
		undecided: applications.filter(
			(app) => app.decision === "pending" || app.decision === "shortlist",
		).length,
		pendingOffers: applications.filter((app) => app.offerStatus === "pending").length,
		futureInterviews: interviews.filter((interview) => interview.startAt > now).length,
		unsentDecisions: applications.filter(
			(app) =>
				(app.decision === "accepted" || app.decision === "rejected") &&
				app.decisionSentAt === undefined,
		).length,
	};
}

export function isPrivateDraft(
	interview: { publishedAt?: number; calendarEventId?: string },
	approved: boolean,
) {
	return interview.publishedAt === undefined && !interview.calendarEventId && !approved;
}

export function calculateOfferDeadline(now: number, retentionAt: number) {
	return Math.min(retentionAt, now + 7 * 86400000);
}

export * from "./interview";

export function isOfferUnanswered(app: { decisionSentAt?: number; offerStatus: string }) {
	return (
		app.decisionSentAt !== undefined &&
		(app.offerStatus === "pending" || app.offerStatus === "expired")
	);
}
