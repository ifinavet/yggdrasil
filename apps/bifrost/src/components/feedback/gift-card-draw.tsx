"use client";

import { api } from "@workspace/backend/convex/api";
import {
	previousSemesters,
	STATS_WINDOW_SIZE,
	semesterFromKey,
	semesterKey,
} from "@workspace/shared/products";
import { latestSemester } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CopyIcon, GiftIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { currentSemester, SemesterSelect } from "@/components/products/semester-select";
import { randomIndexBelow } from "@/utils/random";

type Draw = FunctionReturnType<typeof api.feedback.draw.candidates>;
type Candidate = Draw["candidates"][number];

function counted(count: number, singular: string, plural: string) {
	return `${count} ${count === 1 ? singular : plural}`;
}

export function GiftCardDraw() {
	const [semester, setSemester] = useState(() => semesterKey(latestSemester(Date.now())));
	const draw = useQuery(api.feedback.draw.candidates, semesterFromKey(semester));

	return (
		<section className="flex max-w-2xl flex-col gap-6">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<p className="max-w-[46ch] text-sm text-muted-foreground">
					Alle som har svart på minst ett tilbakemeldingsskjema er med, med ett lodd hver. Interne i
					Navet er holdt utenfor.
				</p>
				<SemesterSelect
					semesters={previousSemesters(currentSemester(), STATS_WINDOW_SIZE)}
					value={semester}
					onChange={setSemester}
				/>
			</div>
			{draw ? (
				<CandidateDraw key={semester} draw={draw} />
			) : (
				<output className="text-sm text-muted-foreground">Henter deltakere …</output>
			)}
		</section>
	);
}

function CandidateDraw({ draw: { candidates, answeredEvents } }: Readonly<{ draw: Draw }>) {
	const [winner, setWinner] = useState<Candidate>();

	if (candidates.length === 0)
		return <p className="text-sm">Ingen kan trekkes for dette semesteret.</p>;

	async function copyUsernames() {
		try {
			await navigator.clipboard.writeText(candidates.map(({ username }) => username).join("\n"));
			toast.success("Brukernavnene er kopiert");
		} catch {
			toast.error("Kunne ikke kopiere brukernavnene. Prøv igjen.");
		}
	}

	return (
		<>
			<div className="flex flex-wrap items-center justify-between gap-4">
				<p className="font-medium">
					{counted(candidates.length, "person", "personer")} fra{" "}
					{counted(answeredEvents, "arrangement", "arrangementer")}
				</p>
				<div className="flex gap-2">
					<Button variant="outline" onClick={() => void copyUsernames()}>
						<CopyIcon />
						Kopier brukernavn
					</Button>
					<Button onClick={() => setWinner(candidates[randomIndexBelow(candidates.length)])}>
						<GiftIcon />
						{winner ? "Trekk på nytt" : "Trekk vinner"}
					</Button>
				</div>
			</div>
			<output className="block empty:hidden">
				{winner && (
					<span className="flex flex-col gap-1 rounded-lg bg-primary-light px-5 py-4">
						<span className="text-sm">Vinner</span>
						<span className="text-xl font-bold">{winner.name}</span>
						<span>{winner.username}</span>
					</span>
				)}
			</output>
			<div className="overflow-hidden rounded-lg border bg-card">
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Navn</TableHead>
							<TableHead>Brukernavn</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{candidates.map(({ userId, name, username }) => (
							<TableRow key={userId}>
								<TableCell>{name}</TableCell>
								<TableCell>{username}</TableCell>
							</TableRow>
						))}
					</TableBody>
				</Table>
			</div>
		</>
	);
}
