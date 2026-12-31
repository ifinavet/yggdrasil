"use client";

import { getDegreeName, type StudyProgram } from "@workspace/shared/constants";
import type { RegistrantStatistics } from "@workspace/shared/feedback/report";
import { buildStudyTable, LATE_YEAR } from "@workspace/shared/feedback/studies";
import { FilterSegments } from "@workspace/ui/components/filter-segments";
import { cn } from "@workspace/ui/lib/utils";
import { useState } from "react";

const SHORT_PROGRAM_NAMES: Partial<Record<StudyProgram, string>> = {
	"Informatikk: programmering og systemarkitektur": "Prosa",
	"Informatikk: design, bruk og interaksjon": "Design",
	"Informatikk: digital økonomi og ledelse": "Digøk",
	"Informatikk: språkteknologi": "Språktek",
	"Informatikk: maskinlæring og kunstig intelligens": "Maki",
	"Informatikk: robotikk og intelligente systemer": "Robotikk",
	Informasjonssikkerhet: "Infosek",
	"Digitalisering i helsesektoren": "Dighel",
};
const SHADES = [
	"bg-primary-text/12",
	"bg-primary-text/28",
	"bg-primary-text/80 text-background",
	"bg-primary-text text-background",
];

const getShade = (count: number, largest: number) =>
	count === 0 ? "bg-muted" : SHADES[Math.ceil((count / largest) * SHADES.length) - 1];

export function StudyTable({ registrants }: Readonly<{ registrants: RegistrantStatistics }>) {
	const [degree, setDegree] = useState<string>();
	const degrees = Object.keys(registrants);
	const { years, rows } = buildStudyTable(registrants, degree);
	const largest = Math.max(1, ...rows.flatMap(({ counts }) => counts));
	return (
		<div className="grid gap-4">
			{degrees.length > 1 && (
				<FilterSegments
					aria-label="Grad"
					options={degrees.map((name) => ({ value: name, label: getDegreeName(name) }))}
					value={degree}
					onChange={setDegree}
				/>
			)}
			<table className="w-full table-fixed border-separate border-spacing-1 text-sm tabular-nums @max-[640px]:border-spacing-0.5 @max-[640px]:text-xs">
				<thead className="text-muted-foreground">
					<tr>
						<th scope="col" className="w-2/5 text-left font-normal @max-[640px]:w-22">
							Studie
						</th>
						{years.map((year) => (
							<th key={year} scope="col" className="font-normal">
								{year}.{year === LATE_YEAR && "+"}
								<span className="@max-[640px]:sr-only"> år</span>
							</th>
						))}
						<th scope="col" className="w-9 font-normal @max-[640px]:w-7">
							Sum
						</th>
					</tr>
				</thead>
				<tbody>
					{rows.map(({ program, counts, total }) => (
						<tr key={program}>
							<th scope="row" lang="nb" className="pr-1 text-left font-normal break-words hyphens-auto">
								<span className="@max-[640px]:hidden">{program}</span>
								<span className="@min-[640px]:hidden">
									{SHORT_PROGRAM_NAMES[program as StudyProgram] ?? program}
								</span>
							</th>
							{counts.map((count, index) => (
								<td
									key={years[index]}
									className={cn("h-9 rounded-[4px] text-center", getShade(count, largest))}
								>
									{count || <span className="sr-only">0</span>}
								</td>
							))}
							<td className="text-center font-semibold">{total}</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
