import { getAuthToken } from "@workspace/auth";
import { api } from "@workspace/backend/convex/api";
import { registrantTotals } from "@workspace/shared/feedback/report";
import DegreeChart from "@workspace/ui/components/feedback/degree-chart";
import ProgramsChart from "@workspace/ui/components/feedback/programs-chart";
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

	const { degreeTotals, programTotals } = registrantTotals(registrantsInfo);

	return (
		<div className="space-y-4">
			<h3 className="border-b pb-2 font-semibold text-3xl tracking-tight">
				Bedriftspresentasjons rapport
			</h3>
			<h4 className="scroll-m-20 font-semibold text-xl tracking-tight">
				Grader- og Studieretninger
			</h4>
			<div className="grid gap-4 md:grid-cols-2">
				<DegreeChart chartData={degreeTotals} />
				<ProgramsChart chartData={programTotals} />
			</div>
			<DegreeTables data={registrantsInfo} />
			<h4 className="scroll-m-20 font-semibold text-xl tracking-tight">Tilbakemeldinger</h4>
			<EventFeedbackPanel preloadedEvent={preloadedEvent} />
		</div>
	);
}
