import type { ApplicationStatus } from "@workspace/shared/semester/labels";

export const FORM_VERSION = 1;

export const MAX_INTERESTED = 500;

export const CONSENT_VERSION = "2026-10";

export const TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
	applied: ["offer_sent", "rejected", "withdrawn"],
	offer_sent: ["confirmed", "new_date_requested", "declined", "applied", "rejected", "withdrawn"],
	new_date_requested: ["offer_sent", "confirmed", "declined", "applied", "rejected", "withdrawn"],
	confirmed: ["applied", "withdrawn"],
	declined: ["applied"],
	rejected: ["applied"],
	withdrawn: ["applied"],
};

export function canTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
	return TRANSITIONS[from].includes(to);
}

export function isActiveApplicationStatus(status: ApplicationStatus): boolean {
	return status !== "declined" && status !== "rejected" && status !== "withdrawn";
}

export function isUnsettledApplicationStatus(status: ApplicationStatus): boolean {
	return status === "applied" || status === "offer_sent" || status === "new_date_requested";
}
