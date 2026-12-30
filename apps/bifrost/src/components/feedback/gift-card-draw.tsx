"use client";

import { api } from "@workspace/backend/convex/api";
import {
	buildSemesterKey,
	formatSemesterLabel,
	listPreviousSemesters,
	parseSemesterKey,
	type SemesterRef,
	STATS_WINDOW_SIZE,
} from "@workspace/shared/products";
import { DATE_PATTERNS, formatOsloDate, getLatestSemester } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { TableRowsSkeleton } from "@workspace/ui/components/loading-skeletons";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@workspace/ui/components/table";
import { copyText } from "@workspace/ui/lib/copy-text";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { CopyIcon, GiftIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { getCurrentSemester, SemesterSelect } from "@/components/products/semester-select";

type Draw = FunctionReturnType<typeof api.feedback.draw.overview>;

function formatCount(count: number, singular: string, plural: string) {
	return `${count} ${count === 1 ? singular : plural}`;
}

export function GiftCardDraw() {
	const [semester, setSemester] = useState(() => buildSemesterKey(getLatestSemester(Date.now())));
	const selected = parseSemesterKey(semester);
	const draw = useQuery(api.feedback.draw.overview, selected);

	return (
		<section className="flex max-w-2xl flex-col gap-6">
			<div className="flex flex-wrap items-center justify-between gap-4">
				<p className="max-w-[46ch] text-sm text-muted-foreground">
					Alle som har svart på minst ett tilbakemeldingsskjema er med, med ett lodd hver. Interne i
					Navet er holdt utenfor.
				</p>
				<SemesterSelect
					semesters={listPreviousSemesters(getCurrentSemester(), STATS_WINDOW_SIZE)}
					value={semester}
					onChange={setSemester}
				/>
			</div>
			{draw ? (
				<SemesterDraw key={semester} semester={selected} draw={draw} />
			) : (
				<CandidateTable candidates={undefined} />
			)}
		</section>
	);
}

function SemesterDraw({
	semester,
	draw: { candidates, answeredEvents, winner },
}: Readonly<{ semester: SemesterRef; draw: Draw }>) {
	const drawWinner = useMutation(api.feedback.draw.drawWinner);
	const [confirming, setConfirming] = useState(false);

	async function confirmDraw() {
		try {
			await drawWinner(semester);
		} catch (error) {
			toast.error(getConvexErrorMessage(error, "Kunne ikke trekke en vinner. Prøv igjen."));
		}
		return true;
	}

	function copyUsernames() {
		copyText(
			candidates.map(({ username }) => username).join("\n"),
			"Brukernavnene er kopiert",
			"Kunne ikke kopiere brukernavnene. Prøv igjen.",
		);
	}

	return (
		<>
			{winner && <Winner winner={winner} />}
			{candidates.length === 0 ? (
				<p className="text-sm">Ingen kan trekkes for dette semesteret.</p>
			) : (
				<>
					<div className="flex flex-wrap items-center justify-between gap-4">
						<p className="font-medium">
							{formatCount(candidates.length, "person", "personer")} fra{" "}
							{formatCount(answeredEvents, "arrangement", "arrangementer")}
						</p>
						<div className="flex gap-2">
							<Button variant="outline" onClick={() => copyUsernames()}>
								<CopyIcon />
								Kopier brukernavn
							</Button>
							{!winner && (
								<Button onClick={() => setConfirming(true)}>
									<GiftIcon />
									Trekk vinner
								</Button>
							)}
						</div>
					</div>
					<CandidateTable candidates={candidates} />
				</>
			)}
			<ConfirmDialog
				open={confirming}
				onOpenChange={setConfirming}
				title={`Trekke vinner for ${formatSemesterLabel(semester)}?`}
				description="Vinneren lagres, og det kan bare trekkes én gang per semester. Vent til alle skjemaene er stengt, så alle får være med."
				confirmLabel="Trekk vinner"
				onConfirm={confirmDraw}
			/>
		</>
	);
}

function Winner({ winner }: Readonly<{ winner: NonNullable<Draw["winner"]> }>) {
	const drawDate = formatOsloDate(winner.drawnAt, DATE_PATTERNS.shortDateWithYear);
	return (
		<output className="flex flex-col gap-1 rounded-lg bg-primary-light px-5 py-4">
			<span className="text-sm">Vinner</span>
			<span className="text-xl font-bold">{winner.name}</span>
			<span>{winner.username}</span>
			<span className="text-sm">
				Trukket {drawDate}
				{winner.drawnBy && ` av ${winner.drawnBy}`}
			</span>
		</output>
	);
}

function CandidateTable({ candidates }: Readonly<{ candidates: Draw["candidates"] | undefined }>) {
	return (
		<Box className="overflow-hidden">
			<Table>
				<TableHeader>
					<TableRow>
						<TableHead>Navn</TableHead>
						<TableHead>Brukernavn</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{!candidates && <TableRowsSkeleton columns={2} label="Henter deltakere" />}
					{candidates?.map(({ userId, name, username }) => (
						<TableRow key={userId}>
							<TableCell>{name}</TableCell>
							<TableCell>{username}</TableCell>
						</TableRow>
					))}
				</TableBody>
			</Table>
		</Box>
	);
}
