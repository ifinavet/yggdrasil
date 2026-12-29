"use client";
import { api } from "@workspace/backend/convex/api";
import { MAX_NOTE_LENGTH } from "@workspace/shared/admissions";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@workspace/ui/components/dialog";
import { Input } from "@workspace/ui/components/input";
import { Label } from "@workspace/ui/components/label";
import { Note } from "@workspace/ui/components/note";
import { Textarea } from "@workspace/ui/components/textarea";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { CalendarDays, ExternalLink, Mail, MapPin } from "lucide-react";
import { Fragment, useEffect, useReducer, useRef, useState } from "react";
import { toast } from "sonner";
import { Availability } from "../interviews/availability";
import { CancelInterviewDialog } from "../interviews/cancel-interview-dialog";
import { InterviewDialog } from "../interviews/interview-dialog";
import {
	buildRoomUrl,
	type Candidate,
	type Decision,
	describeMissingInterview,
	type getDecisionDeliveryState,
	type Interviewer,
	isDecisionLocked,
	offerLabels,
	type Settings,
	watchInterviewStarts,
} from "../model";
import { CandidateProgress } from "./candidate-progress";
import { mergeNotes } from "./notes";
import { DecisionSelect } from "./selection-board";
import { type TimeSuggestion, TimeSuggestions } from "./time-suggestions";

const offerMessages = {
	failed: "Tilbudet kunne ikke sendes. Lukk søknaden og velg «Prøv igjen» i oversikten.",
	queued: "Tilbudet er lagt i kø for utsending.",
	draft:
		"Utkast lagret. Ingen e-post er sendt. Du kan også sende flere svar samlet fra oversikten.",
};

export function CandidateDialog({
	candidate,
	settings,
	onClose,
	onDecisionChange,
	team,
	error,
	busy,
	onSaveRoom,
	onSendReply,
	delivery,
}: Readonly<{
	candidate: Candidate;
	settings: Settings;
	onClose: () => void;
	onDecisionChange: (decision: Decision) => void;
	team: Interviewer[];
	error: string;
	busy: boolean;
	onSaveRoom: (room: string) => void;
	onSendReply: () => void;
	delivery: ReturnType<typeof getDecisionDeliveryState>;
}>) {
	const reviewButton = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (candidate.decision === "accepted" && delivery === "draft")
			reviewButton.current?.scrollIntoView({ block: "nearest" });
	}, [
		candidate.decision,
		candidate.reviewedWorkspaceEmail,
		candidate.offerDeadline,
		candidate.reviewedGroupId,
		delivery,
	]);
	const [noteEdit, setNoteEdit] = useState<{ original: string; text: string; overlap?: string }>();
	const savedNote = candidate.notes ?? "";
	const noteDraft = noteEdit?.text ?? savedNote;
	const hasNoteConflict = noteEdit !== undefined && noteEdit.original !== savedNote;
	const isNoteOversized = noteDraft.length > MAX_NOTE_LENGTH;
	const overlap = noteEdit?.overlap === savedNote;
	const [roomEdit, setRoomEdit] = useState<string>();
	const [manualInterview, setManualInterview] = useState(false);
	const [suggestion, setSuggestion] = useState<TimeSuggestion>();
	const [moveInterview, setMoveInterview] = useState(false);
	const [cancelInterview, setCancelInterview] = useState(false);
	const addNote = useMutation(api.admissions.mutations.addNote);
	const { pending: isSavingNotes, error: noteError, run: saveNotes } = useAsyncAction();
	const interview = candidate.interview;
	const [, refreshTime] = useReducer((count: number) => count + 1, 0);
	useEffect(
		() => (interview ? watchInterviewStarts([interview], refreshTime) : undefined),
		[interview],
	);
	const roomDraft = roomEdit ?? interview?.room ?? settings.room;
	return (
		<Fragment>
			<Dialog open onOpenChange={(open) => !open && onClose()}>
				<DialogContent
					closeLabel="Lukk"
					className="admissions-candidate-dialog max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto p-6 wrap-anywhere sm:max-w-5xl sm:p-8"
					aria-describedby={undefined}
				>
					<DialogHeader>
						<DialogTitle className="text-left text-2xl">{candidate.name}</DialogTitle>
					</DialogHeader>
					{candidate.decision === "accepted" &&
						candidate.offerStatus !== "expired" &&
						!candidate.decisionSentAt && (
							<Note
								action={
									delivery === "draft" && (
										<ActionButton
											type="button"
											ref={reviewButton}
											className="h-auto max-w-full whitespace-normal"
											hint="Forhåndsvis tilbudet til denne søkeren og bekreft før utsending."
											disabled={busy || isSavingNotes}
											onClick={onSendReply}
										>
											<Mail />
											Se gjennom og send tilbud
										</ActionButton>
									)
								}
							>
								{offerMessages[delivery]}
							</Note>
						)}
					<div className="admissions-profile-meta mb-4 flex flex-wrap gap-x-6 gap-y-2 text-base">
						<span>{candidate.program}</span>
						<span>{candidate.year}. år</span>
						<span>Ønsket arbeidsgruppe: {candidate.group}</span>
					</div>
					<div className="admissions-profile admissions-profile-layout grid grid-cols-1 gap-8 text-base leading-relaxed md:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] [&_a]:inline-flex [&_a]:items-center [&_a]:gap-1.5 [&_a]:underline [&_h3]:mb-3 [&_h3]:flex [&_h3]:items-center [&_h3]:gap-2 [&_h3]:font-semibold [&_label]:flex [&_label]:flex-col [&_label]:items-start [&_label]:gap-3 [&_p]:max-w-prose [&_p]:wrap-anywhere [&_p]:whitespace-pre-wrap">
						<div className="admissions-profile-main flex min-w-0 flex-col gap-8">
							<section>
								<h3>Fortell litt om deg selv</h3>
								<p>{candidate.about}</p>
							</section>
							<section>
								<h3>Hvorfor vil du bli med i Navet?</h3>
								<p>{candidate.motivation}</p>
							</section>

							<div className="grid min-w-0 gap-2">
								<Label htmlFor="interview-notes">Intervjunotater</Label>
								<div id="interview-notes-hint" className="grid gap-1 text-sm text-muted-foreground">
									<p>
										Kun for styret. Søkeren ser ikke notatene. Bruk dem til å sammenligne kandidater
										under utvelgelsen.
									</p>
									{!interview && (
										<p>
											Ingen intervjutid er registrert. Du kan likevel skrive notater hvis samtalen
											allerede har funnet sted.
										</p>
									)}
									{interview && interview.startAt > Date.now() && (
										<p className="font-medium text-foreground">
											Intervjuet er planlagt{" "}
											{formatOsloDate(interview.startAt, "EEE d. MMM 'kl.' HH:mm")}. Du kan skrive
											notater nå hvis dere allerede har snakket sammen.
										</p>
									)}
								</div>
								<Textarea
									id="interview-notes"
									aria-describedby="interview-notes-hint"
									maxLength={MAX_NOTE_LENGTH}
									className="text-base leading-relaxed font-normal"
									rows={4}
									value={noteDraft}
									disabled={isSavingNotes}
									onChange={(e) =>
										setNoteEdit({
											...noteEdit,
											original: noteEdit?.original ?? savedNote,
											text: e.target.value,
										})
									}
									placeholder="Notater fra samtalen"
								/>
							</div>
							{hasNoteConflict && (
								<Note tone="bad">
									En annen intervjuer har lagret endringer. Utkastet ditt står over. Siste lagrede
									notat:
									<p className="whitespace-pre-wrap">{savedNote || "Notatet er slettet."}</p>
									{overlap && (
										<p>
											Endringene overlapper. Rediger utkastet over, og velg hvilken versjon du vil
											beholde.
										</p>
									)}
									<ActionButton
										hint={
											overlap
												? "Bruk teksten i feltet i stedet for det siste lagrede notatet. Les gjennom før du lagrer."
												: "Slå sammen endringer på ulike linjer. Les gjennom før du lagrer."
										}
										variant="outline"
										onClick={() => {
											const text = overlap
												? noteDraft
												: mergeNotes(noteEdit.original, savedNote, noteDraft);
											setNoteEdit(
												text === undefined
													? { ...noteEdit, overlap: savedNote }
													: { original: savedNote, text },
											);
										}}
									>
										{overlap ? "Bruk mitt utkast" : "Slå sammen og rediger"}
									</ActionButton>
									<ActionButton
										hint="Behold siste lagrede notat og fjern dine ulagrede endringer."
										variant="ghost"
										onClick={() => setNoteEdit(undefined)}
									>
										Forkast mitt utkast
									</ActionButton>
								</Note>
							)}
							{isNoteOversized && (
								<Note tone="bad">Kort ned notatet til {MAX_NOTE_LENGTH} tegn før du lagrer.</Note>
							)}
							{noteError && <Note tone="bad">{noteError}</Note>}
							<ActionButton
								hint="Lagre for styret. Søkeren får verken varsel eller innsyn."
								disabled={busy || isSavingNotes || hasNoteConflict || isNoteOversized || !noteEdit}
								onClick={() =>
									void saveNotes(
										() =>
											addNote({
												applicationId: candidate._id,
												expectedRevision: candidate.revision,
												note: noteDraft,
											}),
										() => {
											setNoteEdit(undefined);
											toast.success("Notatene er lagret");
										},
										"Handlingen mislyktes. Prøv igjen.",
									)
								}
							>
								Lagre notater
							</ActionButton>
							<div className="admissions-decision flex flex-col gap-3">
								<Label htmlFor="candidate-decision">Vedtak</Label>
								<p id="candidate-decision-help" className="text-sm text-muted-foreground">
									Bruk denne hvis noen takker nei og plassen skal gå til en annen kandidat. Ellers
									setter du vedtak i Utvelgelse.
								</p>
								<DecisionSelect
									candidate={candidate}
									disabled={busy || isSavingNotes}
									onChange={onDecisionChange}
									id="candidate-decision"
									aria-describedby="candidate-decision-help"
									className="w-full"
								/>
							</div>
						</div>
						<aside className="admissions-profile-interview min-w-0 self-start rounded-xl bg-muted p-5 [&_section]:mb-4 [&_section]:flex [&_section]:flex-col [&_section]:gap-4">
							<section>
								<h3>
									<CalendarDays size={16} />
									Intervju
								</h3>
								{interview ? (
									<>
										<p>
											{formatOsloDate(interview.startAt, "EEE d. MMM HH:mm")}–
											{formatOsloDate(interview.endAt, DATE_PATTERNS.time)}
										</p>
										<Label htmlFor="candidate-room">
											Rom
											<Input
												id="candidate-room"
												value={roomDraft}
												onChange={(event) => setRoomEdit(event.target.value)}
												onBlur={(event) => {
													if (!event.target.value.trim()) setRoomEdit(settings.room);
												}}
											/>
										</Label>
										<a
											href={buildRoomUrl(roomDraft || interview.room)}
											target="_blank"
											rel="noreferrer"
										>
											<MapPin size={15} />
											{roomDraft || interview.room}
											<ExternalLink size={13} />
										</a>
										<p>
											{interview.interviewerIds
												.map((id) => team.find((p) => p.id === id)?.name)
												.join(" og ")}
										</p>
									</>
								) : (
									<div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
										<p>{describeMissingInterview(candidate).description}</p>
										<TimeSuggestions
											applicationId={candidate._id}
											periodId={settings._id}
											team={team}
											onPick={setSuggestion}
										/>
									</div>
								)}
								<details className="admissions-availability-details [&_summary]:cursor-pointer [&_summary]:py-2 [&_summary]:font-medium">
									<summary>Tilgjengelige tider</summary>
									<Availability candidate={candidate} />
								</details>
							</section>
							<div className="grid gap-3">
								{error && <Note tone="bad">{error}</Note>}
								{!interview && (
									<ActionButton
										hint="Velg tid, rom og to intervjuere manuelt."
										variant="outline"
										onClick={() => setManualInterview(true)}
									>
										Sett intervjutid
									</ActionButton>
								)}
								{interview && (
									<ActionButton
										hint="Velg nytt tidspunkt og se over endringen før lagring."
										variant="outline"
										onClick={() => setMoveInterview(true)}
									>
										Flytt intervju
									</ActionButton>
								)}
								{interview && (
									<ActionButton
										hint="Se konsekvensene og bekreft før intervjuet avlyses."
										variant="outline"
										onClick={() => setCancelInterview(true)}
									>
										Avlys intervju
									</ActionButton>
								)}
								{interview?.publishedAt && roomDraft.trim() !== interview.room && (
									<p>Ved lagring får kandidaten en e-post med nytt rom.</p>
								)}
								{interview && (
									<ActionButton
										hint={
											interview.publishedAt
												? "Se gjennom e-posten om nytt rom før utsending."
												: "Endre rommet i utkastet uten å varsle søkeren."
										}
										disabled={busy || isSavingNotes || !roomDraft.trim()}
										onClick={() => onSaveRoom(roomDraft)}
									>
										Lagre rom
									</ActionButton>
								)}
								{candidate.decision === "accepted" && !isDecisionLocked(candidate) && (
									<ActionButton
										hint="Endre tilbudet til denne søkeren uten å sende det."
										variant="outline"
										onClick={() => onDecisionChange("accepted")}
									>
										Rediger tilbud
									</ActionButton>
								)}

								{candidate.offerStatus !== "none" && <p>{offerLabels[candidate.offerStatus]}</p>}
								<CandidateProgress candidate={candidate} />
							</div>
						</aside>
					</div>
				</DialogContent>
			</Dialog>
			{(manualInterview || suggestion) && (
				<InterviewDialog
					period={settings}
					candidate={candidate}
					people={team}
					initial={suggestion}
					onClose={() => {
						setManualInterview(false);
						setSuggestion(undefined);
					}}
				/>
			)}
			{moveInterview && interview && (
				<InterviewDialog
					period={settings}
					candidate={candidate}
					people={team}
					existing={interview}
					onClose={() => setMoveInterview(false)}
				/>
			)}
			{cancelInterview && (
				<CancelInterviewDialog candidate={candidate} onClose={() => setCancelInterview(false)} />
			)}
		</Fragment>
	);
}
