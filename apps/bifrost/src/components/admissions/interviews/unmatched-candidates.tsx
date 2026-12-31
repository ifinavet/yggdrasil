"use client";
import { MIN_INTERVIEW_NOTICE_MS } from "@workspace/shared/admissions";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Box } from "@workspace/ui/components/box";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Note } from "@workspace/ui/components/note";
import { useEffect, useReducer, useRef, useState } from "react";
import { type TimeSuggestion, TimeSuggestions } from "../candidates/time-suggestions";
import {
	type Candidate,
	describeMissingInterview,
	type Interviewer,
	type Settings,
	watchInterviewStarts,
} from "../model";
import { Availability } from "./availability";
import { findPeakInterviewTime } from "./availability-demand";
import { InterviewDialog } from "./interview-dialog";

export function UnmatchedCandidates({
	candidates,
	settings,
	interviewers,
	onOpenCandidate,
}: Readonly<{
	candidates: Candidate[];
	settings: Settings;
	interviewers: Interviewer[];
	onOpenCandidate: (id: string) => void;
}>) {
	const heading = useRef<HTMLHeadingElement>(null);
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<{
		id: string;
		initial?: Pick<TimeSuggestion, "room" | "interviewerIds" | "startAt">;
	}>();
	const [filter, setFilter] = useState<number>();
	const [, refreshTime] = useReducer((count: number) => count + 1, 0);
	const now = Date.now();
	const demand = open ? findPeakInterviewTime(settings, candidates, now) : undefined;
	const expiresAt = demand ? demand.startAt - MIN_INTERVIEW_NOTICE_MS + 1 : undefined;
	useEffect(
		() =>
			expiresAt === undefined
				? undefined
				: watchInterviewStarts([{ startAt: expiresAt }], refreshTime, now),
		[expiresAt, now],
	);
	const filteredDemand = demand && filter === demand.startAt ? demand : undefined;
	const isSingle = demand?.candidates.length === 1;
	const filterLabel = isSingle ? "Vis denne søkeren" : "Vis bare disse søkerne";
	const selected = candidates.find((candidate) => candidate._id === editing?.id);
	return (
		<>
			<ActionButton
				hint="Se hvem som mangler tid, kontakt søkeren eller planlegg intervjuet."
				variant="outline"
				onClick={() => {
					setFilter(undefined);
					setOpen(true);
				}}
			>
				Mangler intervjutid ({candidates.length})
			</ActionButton>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent
					onOpenAutoFocus={(event) => {
						event.preventDefault();
						heading.current?.focus();
					}}
					aria-describedby={undefined}
					className="max-h-[85dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto sm:max-w-2xl"
				>
					<DialogHeader>
						<DialogTitle tabIndex={-1} ref={heading}>
							Kandidater uten intervjutid
						</DialogTitle>
					</DialogHeader>
					<p className="text-sm">
						Sjekk tidene søkeren har oppgitt. Avtal ny tid med søkeren ved avlysning eller hvis
						ingen tider passer. Lagre som utkast og velg «Godkjenn forslag» i kalenderen for å sende
						invitasjonene.
					</p>
					{demand && (
						<Note>
							<div className="grid gap-2 wrap-anywhere">
								<strong>
									{isSingle ? "Mulig intervjutid" : "Flest kan"}{" "}
									{formatOsloDate(demand.startAt, DATE_PATTERNS.weekdayDateTime)}
								</strong>
								<p>
									{isSingle
										? "Én søker har oppgitt denne tiden."
										: `${demand.candidates.length} søkere har oppgitt denne tiden.`}{" "}
									Sjekk rom og to ledige intervjuere per samtale. Tiden er ikke reservert.
								</p>
								<ActionButton
									variant="outline"
									className="h-auto w-fit max-w-full whitespace-normal"
									hint={
										filteredDemand
											? "Vis alle som mangler intervjutid."
											: "Vis søkerne som kan da, og fyll inn tidspunktet når du velger «Sett intervjutid»."
									}
									onClick={() => setFilter(filteredDemand ? undefined : demand.startAt)}
								>
									{filteredDemand ? "Vis alle søkerne" : filterLabel}
								</ActionButton>
							</div>
						</Note>
					)}
					<ul className="grid min-w-0 gap-3">
						{(filteredDemand?.candidates ?? candidates).map((candidate) => (
							<Box
								as="li"
								tone="plain"
								key={candidate._id}
								className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 p-4 wrap-anywhere"
							>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<ActionButton
										hint="Åpne søknaden og se intervjunotatene."
										variant="link"
										className="h-auto max-w-full min-w-0 p-0 text-left font-semibold whitespace-normal"
										onClick={() => {
											setOpen(false);
											onOpenCandidate(candidate._id);
										}}
									>
										{candidate.name}
									</ActionButton>
									<span className="text-sm font-medium">
										{describeMissingInterview(candidate).label}
									</span>
								</div>
								<Availability candidate={candidate} />
								<div className="flex flex-wrap items-start gap-2">
									{candidate.email ? (
										<ActionButton
											hint="Åpne en ny melding til søkeren i e-postprogrammet ditt."
											variant="outline"
											asChild
										>
											<a href={`mailto:${candidate.email}`}>Kontakt søker</a>
										</ActionButton>
									) : (
										<p className="text-sm">E-postadresse mangler.</p>
									)}
									<ActionButton
										hint="Velg intervjutid, rom og to intervjuere for denne søkeren."
										onClick={() =>
											setEditing({
												id: candidate._id,
												initial: filteredDemand
													? { startAt: filteredDemand.startAt, room: "", interviewerIds: [] }
													: undefined,
											})
										}
									>
										Sett intervjutid
									</ActionButton>
									<TimeSuggestions
										applicationId={candidate._id}
										periodId={settings._id}
										team={interviewers}
										onPick={(initial) => setEditing({ id: candidate._id, initial })}
									/>
								</div>
							</Box>
						))}
					</ul>
				</DialogContent>
			</Dialog>
			{selected && (
				<InterviewDialog
					period={settings}
					candidate={selected}
					people={interviewers}
					initial={editing?.initial}
					onClose={() => setEditing(undefined)}
				/>
			)}
		</>
	);
}
