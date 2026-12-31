"use client";

import type { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { isActiveStatus } from "@workspace/shared/semester/labels";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import type { FunctionReturnType } from "convex/server";
import { toast } from "sonner";

export type ApplicationDetails = FunctionReturnType<
	typeof api.semesterPlanning.applications.queries.get
>;
export type Application = Doc<"companyApplications">;

export type SemesterContext = {
	semester: Doc<"semesters">;
	dates: Doc<"semesterDates">[];
	companyByDate: Map<string, string>;
	memberNames: Map<Id<"users">, string>;
};

export function canAssignDate(application: Application, semester: Doc<"semesters">): boolean {
	return isActiveStatus(application.status) && semester.status !== "closed";
}

export function describeClearConsequence(
	application: Pick<Doc<"companyApplications">, "status" | "eventId">,
): string {
	if (application.status === "applied") return "Datoen blir ledig igjen.";
	if (application.status === "confirmed" && application.eventId) {
		return "Arrangementet slettes hvis det aldri har vært publisert, ellers blir det liggende upublisert uten søknaden. Søknaden går tilbake til «Søkt».";
	}
	return application.status === "confirmed"
		? "Søknaden går tilbake til «Søkt»."
		: "Tilbudet som er opprettet slutter å virke, og søknaden går tilbake til «Søkt».";
}

export function describeMoveConsequence(
	application: Pick<Doc<"companyApplications">, "status" | "eventId">,
): string {
	if (application.status === "confirmed") {
		return application.eventId
			? "Arrangementet flyttes til samme tid på den nye datoen, og søknaden er fortsatt bekreftet. Bedriften og påmeldte får ikke e-post om dette."
			: "Søknaden går tilbake til «Søkt», og bedriften må godta den nye datoen på nytt.";
	}
	if (application.status === "offer_sent" || application.status === "new_date_requested") {
		return "Tilbudet som er opprettet slutter å virke.";
	}
	return "";
}

export function collectFreeDates({ dates, companyByDate }: SemesterContext): Set<string> {
	return new Set(
		dates
			.filter((date) => date.closedLabel === undefined && !companyByDate.has(date.date))
			.map((date) => date.date),
	);
}

export function findLatestOffer(offers: Doc<"companyApplicationOffers">[]) {
	return offers.reduce<Doc<"companyApplicationOffers"> | undefined>(
		(latest, offer) => (!latest || offer.sentAt > latest.sentAt ? offer : latest),
		undefined,
	);
}

export function getRequestedDates(
	application: Pick<Application, "status">,
	offer: Pick<Doc<"companyApplicationOffers">, "status" | "requestedDates"> | null | undefined,
): string[] {
	const waiting =
		application.status === "new_date_requested" && offer?.status === "new_date_requested";
	return waiting ? (offer.requestedDates ?? []) : [];
}

export function findLastStatusChange(
	activity: Doc<"companyApplicationActivity">[],
	status: Application["status"],
) {
	return activity
		.filter((entry) => entry.type === "status_changed" && entry.toStatus === status)
		.reduce<Doc<"companyApplicationActivity"> | undefined>(
			(latest, entry) => (!latest || entry._creationTime >= latest._creationTime ? entry : latest),
			undefined,
		);
}

export function useRunMutation() {
	return useAsyncAction(toast.error, true);
}
