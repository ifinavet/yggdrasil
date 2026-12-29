import type { Doc } from "@workspace/backend/convex/dataModel";
import { isActiveStatus } from "@workspace/shared/semester/labels";

type Application = Doc<"companyApplications">;

export type CellKind = "can" | "busy" | "got" | "req";

export function getCellKind({
	application,
	date,
	requested,
	holders,
}: Readonly<{
	application: Pick<Application, "_id" | "status" | "assignedDate" | "availableDates">;
	date: string;
	requested: readonly string[];
	holders: ReadonlyMap<string, Pick<Application, "_id">>;
}>): CellKind | null {
	const active = isActiveStatus(application.status);
	if (active && application.assignedDate === date) return "got";

	const isRequested = active && requested.includes(date);
	if (!isRequested && !application.availableDates.includes(date)) return null;
	const holder = holders.get(date);
	if (!active || (holder && holder._id !== application._id)) return "busy";
	return isRequested ? "req" : "can";
}
