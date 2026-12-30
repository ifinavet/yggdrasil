import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { calculateRegistrantTotals } from "@workspace/shared/feedback/report";
import DegreeChart from "@workspace/ui/components/feedback/degree-chart";
import ProgramsChart from "@workspace/ui/components/feedback/programs-chart";
import { Heading } from "@workspace/ui/components/title";
import { fetchQuery, preloadQuery } from "convex/nextjs";
import { Suspense } from "react";
import DegreeTables from "@/components/events/report/table";
import { EventFeedbackPanel } from "@/components/feedback/event-feedback-panel";

export default function RapportPage(props: Readonly<{ params: Promise<{ slug: string }> }>) {
	return (
		<Suspense fallback={null}>
			<Report {...props} />
		</Suspense>
	);
}

async function Report({ params }: Readonly<{ params: Promise<{ slug: string }> }>) {
	const { slug } = await params;

	const token = await getAuthToken();
	const registrantsInfo = await fetchQuery(
		api.events.registrations.queries.getRegistrantsInfo,
		{ eventIdentifier: slug },
		{ token },
	);
	const preloadedEvent = await preloadQuery(
		api.events.queries.getEvent,
		{ identifier: slug },
		{ token },
	);

	const { degreeTotals, programTotals } = calculateRegistrantTotals(registrantsInfo);

	return (
		<div className="space-y-4">
			<Heading as="h3" size="3xl" underline>
				Bedriftspresentasjons rapport
			</Heading>
			<Heading as="h4" size="xl">
				Grader- og Studieretninger
			</Heading>
			<div className="grid gap-4 md:grid-cols-2">
				<DegreeChart chartData={degreeTotals} />
				<ProgramsChart chartData={programTotals} />
			</div>
			<DegreeTables data={registrantsInfo} />
			<Heading as="h4" size="xl">
				Tilbakemeldinger
			</Heading>
			<EventFeedbackPanel preloadedEvent={preloadedEvent} />
		</div>
	);
}
