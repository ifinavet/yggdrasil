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

export function isDecisionLocked(application: DecisionState) {
	return (
		application.decisionQueuedAt !== undefined ||
		(application.decisionSentAt !== undefined && application.offerStatus !== "expired") ||
		["pending", "accepted", "declined"].includes(application.offerStatus)
	);
}

export function countCloseBlockers(
	applications: readonly (DecisionState & { decision: string })[],
	interviews: readonly { startAt: number }[],
	now: number,
) {
	return {
		undecided: applications.filter(
			(application) => application.decision === "pending" || application.decision === "shortlist",
		).length,
		pendingOffers: applications.filter((application) => application.offerStatus === "pending")
			.length,
		futureInterviews: interviews.filter((interview) => interview.startAt > now).length,
		unsentDecisions: applications.filter(
			(application) =>
				(application.decision === "accepted" || application.decision === "rejected") &&
				application.decisionSentAt === undefined,
		).length,
	};
}

export function isPrivateDraft(
	interview: { publishedAt?: number; calendarEventId?: string },
	isApproved: boolean,
) {
	return interview.publishedAt === undefined && !interview.calendarEventId && !isApproved;
}

export function calculateOfferDeadline(now: number, retentionAt: number) {
	return Math.min(retentionAt, now + 7 * 86400000);
}

export * from "./interview";

export function isOfferUnanswered(application: { decisionSentAt?: number; offerStatus: string }) {
	return (
		application.decisionSentAt !== undefined &&
		(application.offerStatus === "pending" || application.offerStatus === "expired")
	);
}
