"use client";
import { type RegistrantStatistics, registrantTotals } from "@workspace/shared/feedback/report";
import DegreeChart from "./degree-chart";
import ProgramsChart from "./programs-chart";
import DegreeTable from "./degree-table";

export function RegistrationStatistics({ data }: Readonly<{ data: RegistrantStatistics }>) {
	const { degreeTotals, programTotals } = registrantTotals(data);

	return (
		<section className="space-y-4" aria-label="Grader og studieretninger">
			<h3 className="font-semibold text-xl">Grader og studieretninger</h3>
			{degreeTotals.length === 0 ? (
				<p>Ingen registrerte deltakere.</p>
			) : (
				<>
					<div className="grid min-w-0 gap-4 @min-[600px]:grid-cols-2">
						<DegreeChart chartData={degreeTotals} />
						<ProgramsChart chartData={programTotals} />
					</div>
					<DegreeTable data={data} />
				</>
			)}
		</section>
	);
}
