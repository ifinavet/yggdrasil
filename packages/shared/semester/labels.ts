import type { SemesterTerm } from "../time";

export const VENUES = ["campus", "own_premises", "undecided"] as const;
export const APPLICATION_VENUES = [...VENUES, "escape"] as const;
export const VENUE_LABELS: Record<(typeof APPLICATION_VENUES)[number], string> = {
	campus: "På campus (IFI)",
	own_premises: "Egne lokaler",
	undecided: "Avgjøres senere",
	escape: "Escape",
};

export const ESCAPE_ANSWERS = ["yes", "no", "unsure"] as const;
export const ESCAPE_LABELS: Record<(typeof ESCAPE_ANSWERS)[number], string> = {
	yes: "Ja",
	no: "Nei",
	unsure: "Usikker",
};

export const FOOD_PURCHASERS = ["company", "navet", "undecided"] as const;
export const FOOD_PURCHASER_LABELS: Record<(typeof FOOD_PURCHASERS)[number], string> = {
	company: "Vi ordner selv",
	navet: "Navet legger ut og kjøper inn",
	undecided: "Bestemmes senere",
};

export const APPLICATION_STATUSES = [
	"applied",
	"offer_sent",
	"new_date_requested",
	"confirmed",
	"declined",
	"rejected",
	"withdrawn",
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const STATUS_LABELS: Record<ApplicationStatus, string> = {
	applied: "Søkt",
	offer_sent: "Tilbud opprettet",
	new_date_requested: "Ny dato ønsket",
	confirmed: "Bekreftet",
	declined: "Avslått av bedriften",
	rejected: "Avslått av Navet",
	withdrawn: "Arkivert",
};

export const REJECTION_REASONS = ["no_date", "not_a_fit", "late", "other"] as const;
export type RejectionReason = (typeof REJECTION_REASONS)[number];

export const REJECTION_REASON_LABELS: Record<RejectionReason, string> = {
	no_date: "Ingen ledig dato",
	not_a_fit: "Passer ikke for Navet",
	late: "For sen søknad",
	other: "Annet",
};

export const DECLINE_REASONS = ["date", "price", "no_capacity", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

export const DECLINE_REASON_LABELS: Record<DeclineReason, string> = {
	date: "Datoen passer ikke",
	price: "Prisen er for høy",
	no_capacity: "Vi har ikke kapasitet",
	other: "Annet",
};

export function isActiveStatus(status: ApplicationStatus): boolean {
	return status !== "declined" && status !== "rejected" && status !== "withdrawn";
}

export function isReadyForOffer({
	status,
	assignedDate,
}: Readonly<{ status: ApplicationStatus; assignedDate?: string }>): boolean {
	return status === "applied" && assignedDate !== undefined;
}

export const SEMESTER_LABEL = "Semester";

export const TERM_LABELS: Record<SemesterTerm, string> = { spring: "Våren", autumn: "Høsten" };

export function formatSemesterName(
	term: SemesterTerm,
	year: number,
	{ inSentence = false } = {},
): string {
	const label = TERM_LABELS[term];
	return `${inSentence ? label.toLowerCase() : label} ${year}`;
}

export function formatClosedLabel(closedLabel: string): string {
	return closedLabel.trim() || "Stengt";
}

export function formatStudentRange(min: number, max: number): string {
	return min === max ? String(max) : `${min}–${max}`;
}
