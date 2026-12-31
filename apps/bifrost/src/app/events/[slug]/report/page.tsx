import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { fetchQuery, preloadQuery } from "convex/nextjs";
import { Suspense } from "react";
import { EventReport } from "@/components/feedback/report/event-report";
import { ReportSkeleton } from "@/components/feedback/report/report-skeleton";

type ReportPageProps = Readonly<{ params: Promise<{ slug: string }> }>;

export default function ReportPage(props: ReportPageProps) {
	return (
		<Suspense fallback={<ReportSkeleton />}>
			<Report {...props} />
		</Suspense>
	);
}

async function Report({ params }: ReportPageProps) {
	const { slug } = await params;
	const token = await getAuthToken();
	const [registrants, preloadedEvent] = await Promise.all([
		fetchQuery(
			api.events.registrations.queries.getRegistrantsInfo,
			{ eventIdentifier: slug },
			{ token },
		),
		preloadQuery(api.events.queries.getEvent, { identifier: slug }, { token }),
	]);
	return <EventReport preloadedEvent={preloadedEvent} registrants={registrants} />;
}
