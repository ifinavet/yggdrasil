import type { Doc } from "@workspace/backend/convex/dataModel";
import { isActiveStatus } from "@workspace/shared/semester/labels";

type Application = Doc<"companyApplications">;

function isReadyForOffer(application: Application): boolean {
	return application.assignedDate !== undefined && application.status === "applied";
}

export function summarizeDistribution(applications: readonly Application[]) {
	const active = applications.filter((application) => isActiveStatus(application.status));
	const holders = new Map<string, Application>();
	for (const application of active) {
		if (application.assignedDate) holders.set(application.assignedDate, application);
	}

	return {
		holders,
		readyForOffer: active.filter(isReadyForOffer),
		waiting: active.filter((application) => application.status !== "confirmed"),
		eventlessApplications: active.filter(
			(application) => application.status === "confirmed" && application.eventId === undefined,
		),
		newDateRequests: active.filter((application) => application.status === "new_date_requested"),
	};
}

export function sortForMatrix(applications: readonly Application[]): Application[] {
	const rank = (application: Application) => (isActiveStatus(application.status) ? 0 : 1);
	return [...applications].sort((a, b) => rank(a) - rank(b) || a._creationTime - b._creationTime);
}
