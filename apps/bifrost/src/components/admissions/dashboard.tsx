"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { type AdmissionsGuideStep, makeSchedulingDays } from "@workspace/shared/admissions";
import { getLocalDateMinute } from "@workspace/shared/time";
import { getConvexErrorMessage, pluralize } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Note } from "@workspace/ui/components/note";
import { Switch } from "@workspace/ui/components/switch";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";

import { useAction, useMutation, useQuery } from "convex/react";
import { CalendarDays, Columns3, Mail, Maximize2, Plus, Settings2, Users, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageSkeleton } from "@/components/common/page-skeleton";
import type { DataTableFeatures } from "@/components/common/tables/data-table";
import { DataTable } from "@/components/common/tables/table";
import { CandidateDialog } from "./candidates/candidate-dialog";
import { CandidateFilters } from "./candidates/candidate-filters";
import { OfferDialog } from "./candidates/offer-dialog";
import { SelectionBoard } from "./candidates/selection-board";
import { DeliveryIssue } from "./delivery-issue";
import { DeliveryStatus } from "./delivery-status";
import { GuideHint, GuideProvider, GuideReplay } from "./guide/guide";
import { CalendarDialog } from "./interviews/calendar-dialog";
import { InterviewCalendar } from "./interviews/interview-calendar";
import { MailReview, type Review } from "./mail-review";
import {
	type Candidate,
	type Decision,
	decisionLabels,
	formatPublicationLabel,
	getDecisionDeliveryState,
	type Overview,
	offerLabels,
} from "./model";
import { SettingsDialog } from "./period/settings-dialog";
import { RoundButton, type RoundDirection, type RoundReview } from "./round-button";

export function AdmissionsDashboard() {
	const overview = useQuery(api.admissions.queries.adminOverview, {});
	const setDecision = useMutation(api.admissions.mutations.setDecision);
	const assignRooms = useMutation(api.admissions.board.assignRooms);
	const changeRound = useMutation(api.admissions.board.changeRound);
	const sendDecision = useMutation(api.admissions.mutations.sendDecision);
	const publish = useMutation(api.admissions.mutations.publish);
	const setHidden = useMutation(api.admissions.board.setHidden);
	const generateSchedule = useAction(api.admissions.interviews.calendar.generateSchedule);
	const [view, setView] = useState<AdmissionsView>("calendar");
	const [selectedCandidateId, setSelectedCandidateId] = useState<string | null>(null);
	const [query, setQuery] = useState("");
	const [studyProgram, setStudyProgram] = useState("");
	const [year, setYear] = useState("");
	const [isFullscreen, setIsFullscreen] = useState(false);
	const { isPending: isRunning, error, run } = useAsyncAction();
	const [savingIds, setSavingIds] = useState<string[]>([]);
	const [failedDecisions, setFailedDecisions] = useState<Record<string, string>>({});
	const isBusy = isRunning || savingIds.length > 0;

	const [offerCandidateId, setOfferCandidateId] = useState<string | null>(null);
	const [review, setReview] = useState<Review>();
	const [isConfiguring, setIsConfiguring] = useState(false);
	const [isCalendarOpen, setIsCalendarOpen] = useState(false);

	const runWithToast = (action: () => Promise<unknown>, message: string) =>
		run(action, () => toast.success(message), "Handlingen mislyktes. Prøv igjen.");
	if (overview === undefined) return <PageSkeleton label="Laster opptaket" />;
	if (!overview) return <EmptyDashboard />;
	const { period } = overview;
	const { candidates, interviewers, interviews } = overview;
	const days = [
		...new Set([
			...makeSchedulingDays(period.interviewStartAt, period.interviewEndAt, period.timezone),
			...interviews.map(({ startAt }) => getLocalDateMinute(startAt, period.timezone).day),
		]),
	].sort((a, b) => a.localeCompare(b));
	const selectedCandidate = overview.candidates.find(
		(candidate) => candidate._id === selectedCandidateId,
	);
	const offerRecipient = overview.candidates.find(
		(candidate) => candidate._id === offerCandidateId,
	);
	const pendingCandidates = overview.candidates.filter(
		(candidate) =>
			candidate.offerStatus !== "expired" &&
			!candidate.decisionSentAt &&
			candidate.decisionQueuedAt === undefined &&
			(candidate.decision === "accepted" || candidate.decision === "rejected"),
	);
	const failures = candidates.filter((c) => failedDecisions[c._id]);
	const saveStatusText =
		failures.length || error ? "Noen vedtak ble ikke lagret" : "Alle endringer er lagret";
	const guideSteps = listAvailableGuideSteps(
		period.status,
		interviews.length,
		pendingCandidates.length,
	);
	const visibleCandidates = candidates.filter(
		(candidate) =>
			candidate.name.toLocaleLowerCase("nb").includes(query.toLocaleLowerCase("nb")) &&
			(!studyProgram || candidate.program === studyProgram) &&
			(!year || candidate.year === Number(year)),
	);
	const openCandidate = (id: string) => setSelectedCandidateId(id);
	const hiddenCount = candidates.length - visibleCandidates.length;
	const buildRoundReview = (direction: RoundDirection): RoundReview => {
		const submit = () =>
			runWithToast(
				() =>
					changeRound({
						periodId: period._id,
						expectedRevision: period.revision,
						direction,
						expectedCandidates: candidates.map(({ _id, decisionRevision }) => ({
							applicationId: _id,
							decisionRevision,
						})),
					}),
				direction === "previous" ? "Forrige runde er gjenopprettet" : "Neste runde er klar",
			);
		const rejectionCount = candidates.filter(
			(candidate) => candidate.decision === "pending",
		).length;
		const consequence =
			direction === "next"
				? `${rejectionCount} får avslag i denne runden.`
				: "Forrige utvalg gjenopprettes.";
		return {
			description: `Dette gjelder alle ${candidates.length} kandidater, også ${pluralize(hiddenCount, "skjult kandidat", "skjulte kandidater")}. ${consequence} Ingen e-post sendes.`,
			submit,
		};
	};
	const assignCandidateRooms = (candidateIds: string[], room: string, recipients: Candidate[]) =>
		runWithToast(
			() =>
				assignRooms({
					periodId: period._id,
					expectedRevision: period.revision,
					applicationIds: candidateIds as Id<"admissionApplications">[],
					recipients: recipients.map(({ _id, revision, email }) => ({
						applicationId: _id,
						revision,
						email: email ?? "",
					})),
					room,
				}),
			"Romfordelingen er lagret",
		);
	const sendReply = (candidate: Candidate) =>
		sendDecision({
			applicationId: candidate._id,
			expectedRevision: candidate.revision,
			recipient: candidate.email ?? "",
		});
	const saveRooms = async (candidateIds: string[], room: string) => {
		const recipients = candidates.filter(
			(row) =>
				candidateIds.includes(row._id) &&
				row.interview?.publishedAt !== undefined &&
				row.interview.room !== room.trim(),
		);
		if (!recipients.length) return await assignCandidateRooms(candidateIds, room, recipients);
		setReview({
			kind: "room",
			room,
			title: "Sende nytt rom?",
			label: "Lagre og send",
			description: `${recipients.length} får e-post om romendringen. Utkast lagres uten e-post.`,
			candidates: recipients,
			submit: () => assignCandidateRooms(candidateIds, room, recipients),
		});
		return true;
	};
	const publicationLabelById = new Map(
		interviews.map((interview) => [
			interview._id,
			formatPublicationLabel(interview, overview.jobs),
		]),
	);
	const invitations = candidates.filter(
		(row) => row.interview && publicationLabelById.get(row.interview._id) === "Utkast",
	);
	const reviewReplies = (rows: Candidate[], isSingle = false) => {
		const count = rows.filter((row) => row.decision === "accepted").length;
		setReview({
			kind: "decision",
			candidates: rows,
			title: isSingle ? "Sende tilbudet?" : "Send svar til kandidatene?",
			description: `${count} tilbud og ${rows.length - count} avslag. Kontroller mottakerne før utsending.`,
			label: isSingle ? "Send tilbud" : "Send svar",
			submit: () =>
				runWithToast(
					async () => {
						const results = await Promise.allSettled(rows.map(sendReply));
						const failed = results.find((result) => result.status === "rejected");
						if (failed?.status === "rejected") {
							setReview(undefined);
							throw failed.reason;
						}
					},
					isSingle ? "Tilbudet er lagt i kø for utsending" : "Svarene er lagt i kø for utsending",
				),
		});
	};
	function clearFailure(id: string) {
		setFailedDecisions((previous) => {
			const remaining = { ...previous };
			delete remaining[id];
			return remaining;
		});
	}
	const saveDecision = async (id: string, decision: Decision) => {
		const row = overview.candidates.find((candidate) => candidate._id === id);
		if (!row || savingIds.includes(id)) return;
		if (decision === "accepted") {
			setOfferCandidateId(id);
			return;
		}
		setSavingIds((ids) => [...ids, id]);
		clearFailure(id);
		try {
			await setDecision({ applicationId: row._id, expectedRevision: row.revision, decision });
		} catch (cause) {
			const message = getConvexErrorMessage(cause, "Prøv igjen.");
			setFailedDecisions((previous) => ({
				...previous,
				[id]: `Vedtaket for ${row.name} ble ikke lagret. ${message}`,
			}));
		} finally {
			setSavingIds((ids) => ids.filter((entry) => entry !== id));
		}
	};
	return (
		<GuideProvider available={guideSteps}>
			<section
				className={`admissions flex min-w-0 flex-col gap-6 pb-8 ${isFullscreen ? "admissions-fullscreen fixed inset-0 z-40 overflow-auto bg-background p-4 md:px-8 md:py-6" : ""}`}
			>
				<div className="admissions-title flex flex-wrap items-center justify-between gap-4">
					<div>
						<Heading size="xl">{period.title}</Heading>
					</div>
					<div className="admissions-actions flex flex-wrap items-center gap-3">
						<label htmlFor="admissions-visible" className="flex items-center gap-2 text-sm">
							<Switch
								id="admissions-visible"
								checked={!period.hidden}
								disabled={isBusy}
								onCheckedChange={(visible) =>
									void runWithToast(
										() => setHidden({ periodId: period._id, hidden: !visible }),
										visible ? "Opptaket vises på ifinavet.no" : "Opptaket er skjult på ifinavet.no",
									)
								}
							/>
							Vis på ifinavet.no
						</label>
						<GuideReplay />
						<ActionButton
							hint={
								isFullscreen
									? "Gå tilbake til vanlig visning."
									: "Skjul navigasjonen og bruk hele skjermen."
							}
							variant="outline"
							aria-label={isFullscreen ? "Avslutt storskjerm" : "Storskjerm"}
							onClick={() => setIsFullscreen(!isFullscreen)}
						>
							{isFullscreen ? <X /> : <Maximize2 />}
						</ActionButton>
						<ActionButton
							hint="Endre søknadsfrist, intervjuere og rom, eller avslutt opptaket."
							variant="outline"
							aria-label="Innstillinger"
							onClick={() => setIsConfiguring(true)}
						>
							<Settings2 />
						</ActionButton>
						<GuideHint step="send">
							<ActionButton
								hint="Se gjennom mottakere, tilbud og avslag før utsending."
								disabled={isBusy || !pendingCandidates.length}
								onClick={() => reviewReplies(pendingCandidates)}
							>
								<Mail />
								Send svar ({pendingCandidates.length})
							</ActionButton>
						</GuideHint>
					</div>
				</div>
				{period.hidden && (
					<Note>
						Opptaket er skjult på ifinavet.no. Søknadsskjemaet i Hugin virker for alle som har
						lenken.
					</Note>
				)}
				{error && (
					<div role="alert">
						<Note tone="bad">{error}</Note>
					</div>
				)}
				{failures.map(({ _id }) => (
					<div key={_id} role="alert">
						<Note tone="bad">{failedDecisions[_id]}</Note>
					</div>
				))}
				{overview.deliveryIssues.map((delivery) => (
					<DeliveryIssue
						key={delivery._id}
						delivery={delivery}
						candidate={candidates.find((candidate) => candidate._id === delivery.applicationId)}
						onOpen={openCandidate}
					/>
				))}
				{overview.candidates.some((row) => row.offerStatus === "declined") && (
					<Note
						tone="warn"
						action={
							<ActionButton
								hint="Åpne kandidatlisten og velg hvem som skal få et nytt tilbud."
								variant="outline"
								onClick={() => setView("candidates")}
							>
								Velg ny kandidat
							</ActionButton>
						}
					>
						{overview.candidates
							.filter((row) => row.offerStatus === "declined")
							.map((row) => row.name)
							.join(", ")}{" "}
						har takket nei.
					</Note>
				)}
				<DeliveryStatus
					candidates={candidates}
					jobs={overview.jobs}
					isClosing={period.status === "closing"}
				/>
				<AdmissionsTabs view={view} onViewChange={setView} candidateCount={candidates.length} />
				{view === "calendar" ? (
					<InterviewCalendar
						candidates={candidates}
						interviews={interviews}
						settings={period}
						days={days}
						interviewers={interviewers}
						publicationLabelById={publicationLabelById}
						isApproved={invitations.length === 0 && interviews.length > 0}
						onOpenCandidate={openCandidate}
						onOpenCalendars={() => setIsCalendarOpen(true)}
						onGenerateSchedule={() =>
							void runWithToast(
								() => generateSchedule({ periodId: period._id, expectedRevision: period.revision }),
								"Nytt forslag er klart",
							)
						}
						onApprove={() =>
							setReview({
								kind: "invite",
								candidates: invitations,
								title: "Sende intervjuinvitasjoner?",
								label: "Send invitasjoner",
								description: `${invitations.length} kandidater får invitasjoner. Tid og rom blir synlige for søkerne.`,
								submit: () =>
									runWithToast(
										() => publish({ periodId: period._id, expectedRevision: period.revision }),
										"Intervjuplanen er klar for utsending",
									),
							})
						}
						onAssignRoom={saveRooms}
					/>
				) : (
					<>
						<div className="admissions-toolbar flex flex-wrap items-center justify-between gap-4">
							<CandidateFilters
								query={query}
								setQuery={setQuery}
								program={studyProgram}
								setProgram={setStudyProgram}
								year={year}
								setYear={setYear}
							/>
							{view === "selection" && (
								<div className="admissions-actions flex flex-wrap items-center gap-3">
									<output className="text-sm text-muted-foreground">
										{isBusy ? "Lagrer vedtak…" : saveStatusText}
									</output>
									<span>Runde {period.roundHistory.length + 1}</span>
									{(["previous", "next"] as const).map((direction) => (
										<RoundButton
											key={direction}
											direction={direction}
											disabled={
												isBusy ||
												(direction === "previous"
													? !period.roundHistory.length
													: !candidates.some((candidate) => candidate.decision === "shortlist"))
											}
											hasHiddenCandidates={hiddenCount > 0}
											error={error}
											buildReview={() => buildRoundReview(direction)}
										/>
									))}
								</div>
							)}
						</div>
						{view === "selection" ? (
							<>
								<Note>
									Hvert vedtak lagres automatisk. Vent til «Alle endringer er lagret» før du lukker
									nettleseren. Dra kandidatene dere vil vurdere videre til «Videre». Ved neste runde
									flyttes resten til «Avslått». Dere kan hente dem tilbake. Bruk «Send svar» for å
									se gjennom alle tilbud og avslag. Et enkelt tilbud kan også sendes fra kandidatens
									søknad.
								</Note>
								<SelectionBoard
									candidates={visibleCandidates}
									onSelect={openCandidate}
									savingIds={savingIds}
									onDecisionChange={(id, decision) => void saveDecision(id, decision)}
								/>
							</>
						) : (
							<DataTable
								data={visibleCandidates}
								columns={buildCandidateColumns(openCandidate, overview.jobs)}
							/>
						)}
					</>
				)}
				{selectedCandidate && (
					<CandidateDialog
						key={selectedCandidate._id}
						candidate={selectedCandidate}
						delivery={getDecisionDeliveryState(selectedCandidate, overview.jobs)}
						settings={period}
						interviewers={interviewers}
						error={failedDecisions[selectedCandidate._id] ?? error}
						isBusy={isBusy}
						onClose={() => setSelectedCandidateId(null)}
						onDecisionChange={(decision) => void saveDecision(selectedCandidate._id, decision)}
						onSaveRoom={(room) => void saveRooms([selectedCandidate._id], room)}
						onSendReply={() => reviewReplies([selectedCandidate], true)}
					/>
				)}
				{offerRecipient && (
					<OfferDialog
						retentionAt={period.retentionAt}
						candidate={offerRecipient}
						onSaved={() => {
							clearFailure(offerRecipient._id);
							openCandidate(offerRecipient._id);
						}}
						onClose={() => setOfferCandidateId(null)}
					/>
				)}
				<SettingsDialog
					key={period._id}
					open={isConfiguring}
					onOpenChange={setIsConfiguring}
					overview={overview}
					onSaved={() => toast.success("Innstillingene er lagret")}
				/>
				{isCalendarOpen && (
					<CalendarDialog
						period={period}
						interviewers={overview.interviewers}
						onClose={() => setIsCalendarOpen(false)}
					/>
				)}
				{review && (
					<MailReview review={review} error={error} onClose={() => setReview(undefined)} />
				)}
			</section>
		</GuideProvider>
	);
}

type AdmissionsView = "calendar" | "candidates" | "selection";

function AdmissionsTabs({
	view,
	onViewChange,
	candidateCount,
}: Readonly<{
	view: AdmissionsView;
	onViewChange: (view: AdmissionsView) => void;
	candidateCount: number;
}>) {
	return (
		<nav
			className="admissions-tabs flex flex-wrap items-center gap-1"
			aria-label="Opptaksvisninger"
		>
			{(
				[
					["calendar", CalendarDays, "Intervjuer"],
					["candidates", Users, `Kandidater (${candidateCount})`],
					["selection", Columns3, "Utvelgelse"],
				] as const
			).map(([key, Icon, label]) => {
				const tab = (
					<ActionButton
						hint={
							{
								calendar: "Vis intervjuer og planlegg tider og rom.",
								candidates: "Se alle søkere, vedtak og svar.",
								selection: "Sammenlign søkere og lagre vedtak uten å sende e-post.",
							}[key]
						}
						key={key}
						variant={view === key ? "secondary" : "ghost"}
						aria-pressed={view === key}
						onClick={() => onViewChange(key)}
					>
						<Icon />
						{label}
					</ActionButton>
				);
				return key === "calendar" ? (
					tab
				) : (
					<GuideHint key={key} step={key}>
						{tab}
					</GuideHint>
				);
			})}
		</nav>
	);
}

function EmptyDashboard() {
	const [view, setView] = useState<AdmissionsView>("calendar");
	const [isConfiguring, setIsConfiguring] = useState(false);
	const [query, setQuery] = useState("");
	const [studyProgram, setStudyProgram] = useState("");
	const [year, setYear] = useState("");
	const noop = () => {};
	return (
		<section className="admissions flex min-w-0 flex-col gap-6 pb-8">
			<div className="admissions-title flex flex-wrap items-center justify-between gap-4">
				<Heading size="xl">Ingen aktive opptak</Heading>
				<ActionButton
					hint="Velg datoer, intervjuere og rom for et nytt opptak."
					onClick={() => setIsConfiguring(true)}
				>
					<Plus />
					Start opptak
				</ActionButton>
			</div>
			<AdmissionsTabs view={view} onViewChange={setView} candidateCount={0} />
			{view === "calendar" ? (
				<>
					<InterviewCalendar
						candidates={[]}
						interviews={[]}
						settings={null}
						days={[]}
						interviewers={[]}
						isApproved={false}
						onOpenCandidate={noop}
						onOpenCalendars={noop}
						onGenerateSchedule={noop}
						onApprove={noop}
						onAssignRoom={() => false}
					/>
					<div className="admissions-empty mx-auto grid max-w-prose gap-3 px-2 text-muted-foreground sm:px-6 sm:py-12">
						<p>
							Start opptak åpner et skjema med søknadsperiode, intervjudager, intervjuere,
							intervjulengde og rom. Etterpå går opptaket slik:
						</p>
						<ol className="grid list-decimal gap-1 pl-5">
							<li>
								Studentene søker i Hugin, via lenker fra ifinavet.no, Instagram og andre kanaler,
								mens søknadsperioden er åpen.
							</li>
							<li>
								Dere velger Google-kalenderne til intervjuernes @ifinavet.no-kontoer og får et
								forslag til intervjutider som passer alle. Hver intervjuer kobler sine egne
								kalendere til ifinavet-kalenderen sin, eller blokkerer tidene der de ikke vil
								intervjue manuelt.
							</li>
							<li>Når dere godkjenner forslaget, får kandidatene tiden sin på e-post.</li>
							<li>
								Etter intervjuene vurderer dere kandidatene i runder. I hver runde går noen
								kandidater videre, og resten blir slått ut.
							</li>
							<li>Dere sender tilbud og avslag herfra, og kandidatene svarer på tilbudet.</li>
						</ol>
					</div>
				</>
			) : (
				<>
					<div className="admissions-toolbar flex flex-wrap items-center justify-between gap-4">
						<CandidateFilters
							query={query}
							setQuery={setQuery}
							program={studyProgram}
							setProgram={setStudyProgram}
							year={year}
							setYear={setYear}
						/>
					</div>
					{view === "selection" ? (
						<SelectionBoard candidates={[]} onSelect={noop} onDecisionChange={noop} />
					) : (
						<DataTable data={[]} columns={buildCandidateColumns(noop)} />
					)}
				</>
			)}
			<SettingsDialog
				open={isConfiguring}
				onOpenChange={setIsConfiguring}
				onSaved={() => toast.success("Opptaket er opprettet")}
			/>
		</section>
	);
}

function listAvailableGuideSteps(
	status: Doc<"admissionPeriods">["status"],
	interviewCount: number,
	pendingCount: number,
) {
	const steps = new Set<AdmissionsGuideStep>();
	if (status === "open" && interviewCount === 0) {
		steps.add("calendars");
		steps.add("generate");
	}
	if (status === "open" && interviewCount > 0) steps.add("approve");
	if (status === "published") {
		steps.add("candidates");
		steps.add("selection");
	}
	if (pendingCount > 0) steps.add("send");
	return steps;
}

function buildCandidateColumns(
	openCandidate: (id: string) => void,
	jobs: Overview["jobs"] = [],
): ColumnDef<DataTableFeatures, Candidate>[] {
	return [
		{
			accessorKey: "name",
			header: "Kandidat",
			cell: ({ row }) => (
				<ActionButton
					hint="Les søknaden, skriv notater eller endre intervju og vedtak."
					variant="link"
					onClick={() => openCandidate(row.original._id)}
				>
					{row.original.name}
				</ActionButton>
			),
		},
		{ accessorKey: "program", header: "Linje" },
		{ accessorKey: "year", header: "År" },
		{ accessorKey: "group", header: "Ønsket arbeidsgruppe" },
		{
			accessorFn: (candidate) => decisionLabels[candidate.decision],
			header: "Vedtak",
			cell: ({ row: { original } }) => (
				<StatusLabel status={original.decision} text={decisionLabels[original.decision]} />
			),
		},
		{
			accessorFn: (row) => getReplyLabel(row, jobs),
			header: "Svar",
			cell: ({ row: { original } }) => (
				<StatusLabel status={original.offerStatus} text={getReplyLabel(original, jobs)} />
			),
		},
	];
}
function getReplyLabel(candidate: Candidate, jobs: Overview["jobs"]) {
	if (candidate.offerStatus !== "none") return offerLabels[candidate.offerStatus];
	if (candidate.decisionSentAt) return "";
	const delivery = getDecisionDeliveryState(candidate, jobs);
	if (delivery === "failed") return "Utsending feilet";
	if (delivery === "queued") return "I kø";
	if (candidate.decision === "accepted") return "Utkast";
	return "";
}
function StatusLabel({
	status,
	text,
}: Readonly<{ status: Decision | Candidate["offerStatus"]; text: string }>) {
	if (!text) return null;
	let color = "bg-muted text-muted-foreground";
	if (status === "accepted") color = "bg-success-surface text-success-surface-foreground";
	if (status === "declined" || status === "rejected")
		color = "bg-danger-surface text-danger-surface-foreground";
	return <span className={`rounded-md px-2 py-1 text-xs font-medium ${color}`}>{text}</span>;
}
