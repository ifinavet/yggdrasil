"use client";
import { ActionButton } from "@workspace/ui/components/action-button";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { useRef, useState } from "react";
import { type TimeSuggestion, TimeSuggestions } from "../candidates/time-suggestions";
import { type Candidate, type Interviewer, missingInterview, type Settings } from "../model";
import { Availability } from "./availability";
import { InterviewDialog } from "./interview-dialog";

export function UnmatchedCandidates({
	candidates,
	settings,
	team,
	onOpenCandidate,
}: Readonly<{
	candidates: Candidate[];
	settings: Settings;
	team: Interviewer[];
	onOpenCandidate: (id: string) => void;
}>) {
	const heading = useRef<HTMLHeadingElement>(null);
	const [open, setOpen] = useState(false);
	const [editing, setEditing] = useState<{ id: string; initial?: TimeSuggestion }>();
	const selected = candidates.find((candidate) => candidate._id === editing?.id);
	return (
		<>
			<ActionButton
				hint="Se hvem som mangler tid, kontakt søkeren eller planlegg intervjuet."
				variant="outline"
				onClick={() => setOpen(true)}
			>
				Mangler intervjutid ({candidates.length})
			</ActionButton>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent
					closeLabel="Lukk"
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
					<ul className="grid min-w-0 gap-3">
						{candidates.map((candidate) => (
							<li
								key={candidate._id}
								className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 rounded-lg border p-4 wrap-anywhere"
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
									<span className="text-sm font-medium">{missingInterview(candidate).label}</span>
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
										onClick={() => setEditing({ id: candidate._id })}
									>
										Sett intervjutid
									</ActionButton>
									<TimeSuggestions
										applicationId={candidate._id}
										periodId={settings._id}
										team={team}
										onPick={(initial) => setEditing({ id: candidate._id, initial })}
									/>
								</div>
							</li>
						))}
					</ul>
				</DialogContent>
			</Dialog>
			{selected && (
				<InterviewDialog
					period={settings}
					candidate={selected}
					people={team}
					initial={editing?.initial}
					onClose={() => setEditing(undefined)}
				/>
			)}
		</>
	);
}
