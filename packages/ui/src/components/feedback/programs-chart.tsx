"use client";

import { STUDY_PROGRAMS, type StudyProgram } from "@workspace/shared/constants";
import { toVariableName } from "@workspace/shared/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@workspace/ui/components/card";
import {
	type ChartConfig,
	ChartContainer,
	ChartLegend,
	ChartLegendContent,
	ChartTooltip,
	ChartTooltipContent,
} from "@workspace/ui/components/chart";
import { Pie, PieChart } from "recharts";

const SHORT_LABELS: Partial<Record<StudyProgram, string>> = {
	"Informatikk: programmering og systemarkitektur": "Prosa",
	"Informatikk: design, bruk og interaksjon": "Design",
	"Informatikk: digital økonomi og ledelse": "Digøk",
	"Informatikk: språkteknologi": "Språktek",
	"Informatikk: maskinlæring og kunstig intelligens": "Maki",
	"Informatikk: robotikk og intelligente systemer": "Robotikk",
	Informasjonssikkerhet: "Infosek",
	"Digitalisering i helsesektoren": "Dighel",
	"Computational science": "Computational Science",
	"Data science": "Data Science",
};

const chartConfig: ChartConfig = {
	antall: { label: "Antall" },
	...Object.fromEntries(
		STUDY_PROGRAMS.map((program, index) => [
			toVariableName(program),
			{ label: SHORT_LABELS[program] ?? program, color: `var(--chart-${(index % 5) + 1})` },
		]),
	),
};

export default function ProgramsChart({
	chartData,
}: Readonly<{
	chartData: {
		program: string;
		num: number;
		fill: string;
	}[];
}>) {
	return (
		<Card className="flex flex-col">
			<CardHeader className="items-center pb-0">
				<CardTitle>Antall studenter per program</CardTitle>
			</CardHeader>
			<CardContent className="flex-1 pb-0">
				<ChartContainer
					config={chartConfig}
					className="mx-auto aspect-square max-h-80 pb-0 [&_.recharts-pie-label-text]:fill-foreground!"
				>
					<PieChart>
						<ChartTooltip content={<ChartTooltipContent />} />
						<ChartLegend
							itemSorter={null}
							content={
								<ChartLegendContent
									nameKey="value"
									verticalAlign="top"
									className="flex-wrap gap-1"
								/>
							}
						/>
						<Pie data={chartData} dataKey="num" label nameKey="program" />
					</PieChart>
				</ChartContainer>
			</CardContent>
		</Card>
	);
}
