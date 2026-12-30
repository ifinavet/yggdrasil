import { getAuthToken, hasAdminRights } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { getEventSemester, isEventSemester } from "@workspace/shared/time";
import { fetchQuery, preloadQuery } from "convex/nextjs";
import { PageBreadcrumb } from "@/components/common/page-breadcrumb";
import { EventsOverview } from "@/components/events/overview/events-overview";

export default async function Events({
	searchParams,
}: Readonly<{ searchParams: Promise<{ year?: string; semester?: string }> }>) {
	const params = await searchParams;
	const now = Date.now();
	const current = getEventSemester(now);
	const year = Number.parseInt(params.year ?? "", 10) || current.year;
	const semester = isEventSemester(params.semester) ? params.semester : current.semester;

	const token = await getAuthToken();
	const [preloadedPossibleSemesters, events, isAdmin] = await Promise.all([
		preloadQuery(api.events.queries.getPossibleSemesters),
		fetchQuery(api.events.queries.getAll, { year, semester }, { token }),
		hasAdminRights(),
	]);

	return (
		<>
			<PageBreadcrumb trail={[{ label: "Arrangementer" }]} />

			<EventsOverview
				events={events}
				now={now}
				isAdmin={isAdmin}
				preloadedPossibleSemesters={preloadedPossibleSemesters}
			/>
		</>
	);
}
