import type { Doc } from "@workspace/backend/convex/dataModel";
import { isActiveStatus, isReadyForOffer } from "@workspace/shared/semester/labels";

type Application = Doc<"companyApplications">;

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
	const getStatusRank = (application: Application) => (isActiveStatus(application.status) ? 0 : 1);
	return [...applications].sort(
		(a, b) => getStatusRank(a) - getStatusRank(b) || a._creationTime - b._creationTime,
	);
}
