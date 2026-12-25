import { type Candidate, clock, dateLabel } from "../model";
export function Availability({ candidate }: Readonly<{ candidate: Candidate }>) {
	if (!candidate.availability.length) return <p>Søkeren har ikke oppgitt noen tider.</p>;
	return (
		<ul className="flex flex-wrap gap-2">
			{candidate.availability.map(({ day, start, end }) => (
				<li className="bg-muted rounded-md px-2 py-1 text-sm" key={day + "-" + start}>
					{dateLabel(day)} {clock(start)}–{clock(end)}
				</li>
			))}
		</ul>
	);
}
