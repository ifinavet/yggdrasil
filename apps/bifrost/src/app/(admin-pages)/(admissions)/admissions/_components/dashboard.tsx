"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { type AdmissionsGuideStep, makeSchedulingDays } from "@workspace/shared/admissions";
import { getLocalDateMinute } from "@workspace/shared/time";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { Note } from "@workspace/ui/components/note";
import { Switch } from "@workspace/ui/components/switch";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";

import { useAction, useMutation, useQuery } from "convex/react";
import {
	CalendarDays,
	ChevronLeft,
	ChevronRight,
	Columns3,
	Mail,
	Maximize2,
	Plus,
	Settings2,
	Users,
	X,
} from "lucide-react";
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

export default function AdmissionsDashboard() {
	const overview = useQuery(api.admissions.queries.adminOverview, {});
	const setDecision = useMutation(api.admissions.mutations.setDecision);
	const assignRooms = useMutation(api.admissions.board.assignRooms);
	const changeRound = useMutation(api.admissions.board.changeRound);
	const sendDecision = useMutation(api.admissions.mutations.sendDecision);
	const publish = useMutation(api.admissions.mutations.publish);
	const setHidden = useMutation(api.admissions.board.setHidden);
	const generate = useAction(api.admissions.interviews.calendar.generateSchedule);
	const [view, setView] = useState<AdmissionsView>("calendar");
	const [selected, setSelected] = useState<string | null>(null);
	const [query, setQuery] = useState("");
	const [program, setProgram] = useState("");
	const [year, setYear] = useState("");
	const [fullscreen, setFullscreen] = useState(false);
	const { pending: running, error, run } = useAsyncAction();
	const [saving, setSaving] = useState<string[]>([]);
	const [failedDecisions, setFailedDecisions] = useState<Record<string, string>>({});
	const busy = running || saving.length > 0;

	const [offerCandidate, setOfferCandidate] = useState<string | null>(null);
	const [review, setReview] = useState<Review>();
	const [roundReview, setRoundReview] = useState<{
		description: string;
		submit: () => Promise<boolean>;
	}>();
	const [configure, setConfigure] = useState(false);
	const [calendars, setCalendars] = useState(false);

	const perform = (action: () => Promise<unknown>, message: string) =>
		run(action, () => toast.success(message), "Handlingen mislyktes. Prøv igjen.");
	if (overview === undefined) return <PageSkeleton label="Laster opptaket" />;
	if (!overview) return <EmptyDashboard />;
	const { period } = overview;
	const { candidates, interviewers: team, interviews } = overview;
	const days = [
		...new Set([
			...makeSchedulingDays(period.interviewStartAt, period.interviewEndAt, period.timezone),
			...interviews.map(({ startAt }) => getLocalDateMinute(startAt, period.timezone).day),
		]),
	].sort((a, b) => a.localeCompare(b));
	const current = overview.candidates.find((candidate) => candidate._id === selected);
	const offer = overview.candidates.find((candidate) => candidate._id === offerCandidate);
	const pending = overview.candidates.filter(
		(entry) =>
			entry.offerStatus !== "expired" &&
			!entry.decisionSentAt &&
			entry.decisionQueuedAt === undefined &&
			(entry.decision === "accepted" || entry.decision === "rejected"),
	);
	const failures = candidates.filter((c) => failedDecisions[c._id]);
	const saveStatus =
		failures.length || error ? "Noen vedtak ble ikke lagret" : "Alle endringer er lagret";
	const guideSteps = listAvailableGuideSteps(period.status, interviews.length, pending.length);
	const filtered = candidates.filter(
		(entry) =>
			entry.name.toLocaleLowerCase("nb").includes(query.toLocaleLowerCase("nb")) &&
			(!program || entry.program === program) &&
			(!year || entry.year === Number(year)),
	);
	const openCandidate = (id: string) => setSelected(id);
	const reviewRound = (direction: "next" | "previous") => {
		const submit = () =>
			perform(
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
		const hidden = candidates.length - filtered.length;
		if (!hidden) return void submit();
		const rejected = candidates.filter((entry) => entry.decision === "pending").length;
		const consequence =
			direction === "next"
				? `${rejected} får avslag i denne runden.`
				: "Forrige utvalg gjenopprettes.";
		setRoundReview({
			description: `Dette gjelder alle ${candidates.length} kandidater, også ${hidden} ${hidden === 1 ? "skjult kandidat" : "skjulte kandidater"}. ${consequence} Ingen e-post sendes.`,
			submit,
		});
	};
	const assign = (ids: string[], room: string, recipients: Candidate[]) =>
		perform(
			() =>
				assignRooms({
					periodId: period._id,
					expectedRevision: period.revision,
					applicationIds: ids as Id<"admissionApplications">[],
					recipients: recipients.map(({ _id, revision, email }) => ({
						applicationId: _id,
						revision,
						email: email ?? "",
					})),
					room,
				}),
			"Romfordelingen er lagret",
		);
	const sendReply = (entry: Candidate) =>
		sendDecision({
			applicationId: entry._id,
			expectedRevision: entry.revision,
			recipient: entry.email ?? "",
		});
	const saveRooms = async (ids: string[], room: string) => {
		const recipients = candidates.filter(
			(row) =>
				ids.includes(row._id) &&
				row.interview?.publishedAt !== undefined &&
				row.interview.room !== room.trim(),
		);
		if (!recipients.length) return await assign(ids, room, recipients);
		setReview({
			kind: "room",
			room,
			title: "Sende nytt rom?",
			label: "Lagre og send",
			description: `${recipients.length} får e-post om romendringen. Utkast lagres uten e-post.`,
			candidates: recipients,
			submit: () => assign(ids, room, recipients),
		});
		return true;
	};
	const publication = new Map(
		interviews.map((interview) => [
			interview._id,
			formatPublicationLabel(interview, overview.jobs),
		]),
	);
	const invitations = candidates.filter(
		(row) => row.interview && publication.get(row.interview._id) === "Utkast",
	);
	const reviewReplies = (rows: Candidate[], single = false) => {
		const count = rows.filter((row) => row.decision === "accepted").length;
		setReview({
			kind: "decision",
			candidates: rows,
			title: single ? "Sende tilbudet?" : "Send svar til kandidatene?",
			description: `${count} tilbud og ${rows.length - count} avslag. Kontroller mottakerne før utsending.`,
			label: single ? "Send tilbud" : "Send svar",
			submit: () =>
				perform(
					async () => {
						const results = await Promise.allSettled(rows.map(sendReply));
						const failed = results.find((result) => result.status === "rejected");
						if (failed?.status === "rejected") {
							setReview(undefined);
							throw failed.reason;
						}
					},
					single ? "Tilbudet er lagt i kø for utsending" : "Svarene er lagt i kø for utsending",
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
	const decide = async (id: string, decision: Decision) => {
		const row = overview.candidates.find((entry) => entry._id === id);
		if (!row || saving.includes(id)) return;
		if (decision === "accepted") {
			setOfferCandidate(id);
			return;
		}
		setSaving((ids) => [...ids, id]);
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
			setSaving((ids) => ids.filter((entry) => entry !== id));
		}
	};
	return (
		<GuideProvider available={guideSteps}>
			<section
				className={`admissions flex min-w-0 flex-col gap-6 pb-8 ${fullscreen ? "admissions-fullscreen fixed inset-0 z-40 overflow-auto bg-background p-4 md:px-8 md:py-6" : ""}`}
			>
				<div className="admissions-title flex flex-wrap items-center justify-between gap-4 [&_h1]:text-3xl [&_h1]:font-semibold [&_h1]:tracking-tight">
					<div>
						<h1>Opptak</h1>
						<p>{period.title}</p>
					</div>
					<div className="admissions-actions flex flex-wrap items-center gap-3">
						<label htmlFor="admissions-visible" className="flex items-center gap-2 text-sm">
							<Switch
								id="admissions-visible"
								checked={!period.hidden}
								disabled={busy}
								onCheckedChange={(visible) =>
									void perform(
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
								fullscreen
									? "Gå tilbake til vanlig visning."
									: "Skjul navigasjonen og bruk hele skjermen."
							}
							variant="outline"
							aria-label={fullscreen ? "Avslutt storskjerm" : "Storskjerm"}
							onClick={() => setFullscreen(!fullscreen)}
						>
							{fullscreen ? <X /> : <Maximize2 />}
						</ActionButton>
						<ActionButton
							hint="Endre søknadsfrist, intervjuere og rom, eller avslutt opptaket."
							variant="outline"
							aria-label="Innstillinger"
							onClick={() => setConfigure(true)}
						>
							<Settings2 />
						</ActionButton>
						<GuideHint step="send">
							<ActionButton
								hint="Se gjennom mottakere, tilbud og avslag før utsending."
								disabled={busy || !pending.length}
								onClick={() => reviewReplies(pending)}
							>
								<Mail />
								Send svar ({pending.length})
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
					closing={period.status === "closing"}
				/>
				<AdmissionsTabs view={view} onViewChange={setView} candidateCount={candidates.length} />
				{view === "calendar" ? (
					<InterviewCalendar
						candidates={candidates}
						interviews={interviews}
						settings={period}
						days={days}
						team={team}
						publication={publication}
						approved={invitations.length === 0 && interviews.length > 0}
						onOpenCandidate={openCandidate}
						onOpenCalendars={() => setCalendars(true)}
						onGenerateSchedule={() =>
							void perform(
								() => generate({ periodId: period._id, expectedRevision: period.revision }),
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
									perform(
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
								program={program}
								setProgram={setProgram}
								year={year}
								setYear={setYear}
							/>
							{view === "selection" && (
								<div className="admissions-actions flex flex-wrap items-center gap-3">
									<output className="text-sm text-muted-foreground">
										{busy ? "Lagrer vedtak…" : saveStatus}
									</output>
									<span>Runde {period.roundHistory.length + 1}</span>
									{(["previous", "next"] as const).map((direction) => (
										<ActionButton
											hint={
												direction === "previous"
													? "Gjenopprett utvalget fra forrige runde."
													: "Gå videre med de valgte. Resten under vurdering får avslag uten at det sendes e-post."
											}
											key={direction}
											variant={direction === "previous" ? "outline" : "default"}
											disabled={
												busy ||
												(direction === "previous"
													? !period.roundHistory.length
													: !candidates.some((entry) => entry.decision === "shortlist"))
											}
											onClick={() => reviewRound(direction)}
										>
											{direction === "previous" && <ChevronLeft />}
											{direction === "previous" ? "Forrige runde" : "Neste runde"}
											{direction === "next" && <ChevronRight />}
										</ActionButton>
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
									candidates={filtered}
									onSelect={openCandidate}
									saving={saving}
									onDecisionChange={(id, decision) => void decide(id, decision)}
								/>
							</>
						) : (
							<DataTable
								data={filtered}
								columns={buildCandidateColumns(openCandidate, overview.jobs)}
							/>
						)}
					</>
				)}
				{current && (
					<CandidateDialog
						key={current._id}
						candidate={current}
						delivery={getDecisionDeliveryState(current, overview.jobs)}
						settings={period}
						team={team}
						error={failedDecisions[current._id] ?? error}
						busy={busy}
						onClose={() => setSelected(null)}
						onDecisionChange={(decision) => void decide(current._id, decision)}
						onSaveRoom={(room) => void saveRooms([current._id], room)}
						onSendReply={() => reviewReplies([current], true)}
					/>
				)}
				{offer && (
					<OfferDialog
						retentionAt={period.retentionAt}
						candidate={offer}
						onSaved={() => {
							clearFailure(offer._id);
							openCandidate(offer._id);
						}}
						onClose={() => setOfferCandidate(null)}
					/>
				)}
				<SettingsDialog
					key={period._id}
					open={configure}
					onOpenChange={setConfigure}
					overview={overview}
					onSaved={() => toast.success("Innstillingene er lagret")}
				/>
				{calendars && (
					<CalendarDialog
						period={period}
						people={overview.interviewers}
						onClose={() => setCalendars(false)}
					/>
				)}
				{roundReview && (
					<ConfirmDialog
						confirmHint="Endre utvalget for alle kandidatene uten å sende e-post."
						open
						onOpenChange={(open) => {
							if (!open) setRoundReview(undefined);
						}}
						title="Bytte runde for alle kandidatene?"
						description={roundReview.description}
						confirmLabel="Gå videre"
						error={error}
						onConfirm={roundReview.submit}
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
	const [configure, setConfigure] = useState(false);
	const [query, setQuery] = useState("");
	const [program, setProgram] = useState("");
	const [year, setYear] = useState("");
	const ignore = () => {};
	return (
		<section className="admissions flex min-w-0 flex-col gap-6 pb-8">
			<div className="admissions-title flex flex-wrap items-center justify-between gap-4 [&_h1]:text-3xl [&_h1]:font-semibold [&_h1]:tracking-tight">
				<h1>Opptak</h1>
				<ActionButton
					hint="Velg datoer, intervjuere og rom for et nytt opptak."
					onClick={() => setConfigure(true)}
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
						team={[]}
						approved={false}
						onOpenCandidate={ignore}
						onOpenCalendars={ignore}
						onGenerateSchedule={ignore}
						onApprove={ignore}
						onAssignRoom={() => false}
					/>
					<div className="admissions-empty mx-auto grid max-w-prose gap-3 px-2 text-muted-foreground sm:px-6 sm:py-12">
						<h2 className="text-lg font-medium text-foreground">Ingen aktive opptak</h2>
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
							program={program}
							setProgram={setProgram}
							year={year}
							setYear={setYear}
						/>
					</div>
					{view === "selection" ? (
						<SelectionBoard candidates={[]} onSelect={ignore} onDecisionChange={ignore} />
					) : (
						<DataTable data={[]} columns={buildCandidateColumns(ignore)} />
					)}
				</>
			)}
			<SettingsDialog
				open={configure}
				onOpenChange={setConfigure}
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
			accessorFn: (entry) => decisionLabels[entry.decision],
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
