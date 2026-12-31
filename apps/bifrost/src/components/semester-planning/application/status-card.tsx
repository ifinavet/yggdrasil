"use client";

import { api } from "@workspace/backend/convex/api";
import {
	DECLINE_REASON_LABELS,
	type DeclineReason,
	isActiveStatus,
	REJECTION_REASON_LABELS,
	type RejectionReason,
} from "@workspace/shared/semester/labels";
import { formatDay } from "@workspace/shared/time";
import { capitalize, pluralize } from "@workspace/shared/utils";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { ConfirmBox } from "@workspace/ui/components/confirm-box";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { Note } from "@workspace/ui/components/note";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";
import { Archive, Link2, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { formatShortDay, formatShortDayTitle, formatTimestamp } from "../format";
import { buildOfferEmail, buildOfferUrl, OfferLink } from "../offer-link";
import { StatusIcon } from "../status-badge";
import { AssignDatePanel, useAssignDate } from "./assign-date";
import { getActorName } from "./history-card";
import {
	type ApplicationDetails,
	canAssignDate,
	collectFreeDates,
	findLastStatusChange,
	findLatestOffer,
	getRequestedDates,
	type SemesterContext,
	useRunMutation,
} from "./model";
import { ReasonSelect } from "./reason-select";
import { StatusSteps } from "./status-steps";

type Answer = "assign" | "reject" | "confirm" | "decline";

export function StatusCard({
	details,
	context,
	companyName,
}: Readonly<{ details: ApplicationDetails; context: SemesterContext; companyName: string }>) {
	const { application, offers } = details;
	const { status } = application;

	const [selection, setSelection] = useState<{ answer: Answer; status: typeof status }>();
	const answer = selection?.status === status ? selection.answer : undefined;

	const sendOffer = useMutation(api.semesterPlanning.offers.mutations.sendOffer);
	const reopenApplication = useMutation(api.semesterPlanning.applications.mutations.reopen);
	const { isPending, run } = useRunMutation();
	const { assign, pending: isAssigning } = useAssignDate(application, companyName);

	const offer = findLatestOffer(offers);
	const requestedDates = getRequestedDates(application, offer);

	const canAssign = canAssignDate(application, context.semester);
	const isSemesterClosed = context.semester.status === "closed";
	const assignedDate = application.assignedDate;

	const closeAnswer = () =>
		setSelection((current) => (current === selection ? undefined : current));

	const renderActionButton = (
		label: string,
		onClick: () => void,
		variant: "default" | "outline" | "ghost",
		Icon?: LucideIcon,
	) => (
		<Button
			key={label}
			size="sm"
			variant={variant}
			disabled={isPending || isAssigning}
			onClick={onClick}
		>
			{Icon && <Icon />}
			{label}
		</Button>
	);
	const renderAnswerButton = (
		label: string,
		target: Answer,
		variant: "default" | "outline" = "outline",
	) => (
		<Button
			key={label}
			size="sm"
			variant={variant}
			disabled={isPending || isAssigning}
			aria-expanded={answer === target}
			onClick={() => setSelection(answer === target ? undefined : { answer: target, status })}
		>
			{label}
		</Button>
	);
	const withdrawButton = (
		<WithdrawButton
			key="withdraw"
			details={details}
			companyName={companyName}
			disabled={isPending || isAssigning}
		/>
	);
	const rejectButton = renderAnswerButton("Avslå", "reject");
	const declineButton = renderAnswerButton("Bedriften takket nei", "decline");

	let actions: (ReactNode | false)[];
	switch (status) {
		case "applied":
			actions = assignedDate
				? [
						!isSemesterClosed &&
							renderActionButton(
								"Lag tilbud",
								() =>
									void run(
										() => sendOffer({ applicationId: application._id }),
										() =>
											toast.success(
												"Tilbudet er opprettet. Bifrost sender det ikke, så send lenken til bedriften fra e-posten din.",
											),
									),
								"default",
								Link2,
							),
						!isSemesterClosed &&
							renderActionButton("Fjern dato", () => void assign(null), "outline"),
						withdrawButton,
					]
				: [
						canAssign && renderAnswerButton("Velg dato", "assign", "default"),
						rejectButton,
						withdrawButton,
					];
			break;
		case "offer_sent":
			actions = [
				renderAnswerButton("Marker som bekreftet", "confirm"),
				canAssign && renderAnswerButton("Endre dato", "assign"),
				declineButton,
				withdrawButton,
			];
			break;
		case "new_date_requested":
			actions = [
				canAssign && renderAnswerButton("Velg ny dato", "assign", "default"),
				declineButton,
				rejectButton,
				renderAnswerButton("Marker som bekreftet", "confirm"),
				withdrawButton,
			];
			break;
		case "confirmed":
			actions = [canAssign && renderAnswerButton("Flytt dato", "assign"), withdrawButton];
			break;
		default:
			actions = [
				renderActionButton(
					"Gjenåpne",
					() =>
						void run(
							() => reopenApplication({ applicationId: application._id }),
							() => toast.success("Søknaden er gjenåpnet som «Søkt»."),
						),
					"outline",
				),
			];
	}

	return (
		<Panel>
			<PanelBody className="grid gap-4">
				<StatusSteps details={details} />

				<Note
					tone={status === "new_date_requested" ? "warn" : "info"}
					icon={<StatusIcon status={status} />}
					action={actions}
					className="text-caption"
				>
					<StatusMessage
						details={details}
						context={context}
						companyName={companyName}
						requestedDates={requestedDates}
					/>
					{isSemesterClosed &&
						(status === "applied" || status === "new_date_requested") &&
						" Semesteret er stengt, så datoer og tilbud kan ikke endres."}
				</Note>

				{canAssign && answer === "assign" && (
					<AssignDatePanel
						application={application}
						companyName={companyName}
						context={context}
						requestedDates={requestedDates}
						onClose={closeAnswer}
					/>
				)}
				{answer === "reject" && (
					<RejectForm
						application={application}
						companyName={companyName}
						runMutation={run}
						onClose={closeAnswer}
					/>
				)}
				{answer === "confirm" && (
					<ConfirmOfferForm application={application} runMutation={run} onClose={closeAnswer} />
				)}
				{answer === "decline" && (
					<DeclineForm application={application} runMutation={run} onClose={closeAnswer} />
				)}

				{status === "offer_sent" && offer?.status === "pending" && (
					<PendingOfferLink application={application} offer={offer} />
				)}
			</PanelBody>
		</Panel>
	);
}

type AnswerFormProps = Readonly<{
	application: ApplicationDetails["application"];
	runMutation: ReturnType<typeof useRunMutation>["run"];
	onClose: () => void;
}>;

function RejectForm({
	application,
	companyName,
	runMutation,
	onClose,
}: AnswerFormProps & Readonly<{ companyName: string }>) {
	const reject = useMutation(api.semesterPlanning.applications.mutations.reject);
	const [reason, setReason] = useState<RejectionReason>();

	return (
		<ConfirmBox
			title={`Avslå søknaden fra ${companyName}?`}
			description="Bedriften får ikke e-post om dette. Et tilbud som er opprettet, slutter å virke. Du kan gjenåpne søknaden senere."
			comment={{ label: "Kommentar (valgfritt)" }}
			confirmLabel="Avslå søknaden"
			isDestructive
			onClose={onClose}
			onConfirm={(comment) =>
				runMutation(
					() => reject({ applicationId: application._id, comment, reason }),
					() => {
						toast.success("Søknaden er avslått.");
					},
				)
			}
		>
			<ReasonSelect
				id="rejection-reason"
				label="Årsak (valgfritt)"
				labels={REJECTION_REASON_LABELS}
				value={reason}
				onChange={setReason}
			/>
		</ConfirmBox>
	);
}

function ConfirmOfferForm({ application, runMutation, onClose }: AnswerFormProps) {
	const confirmManually = useMutation(api.semesterPlanning.offers.mutations.confirmManually);
	const assignedDate = application.assignedDate;

	return (
		<ConfirmBox
			title="Marker som bekreftet"
			description={[
				"Bruk dette når bedriften har svart ja utenfor lenken, for eksempel på e-post.",
				assignedDate &&
					`${capitalize(formatDay(assignedDate, "longNoYear"))} blir bekreftet og låst.`,
			]
				.filter(Boolean)
				.join(" ")}
			comment={{
				label: "Hvordan bekreftet bedriften?",
				requiredMessage: "Skriv hvordan bedriften bekreftet.",
			}}
			confirmLabel="Marker som bekreftet"
			onClose={onClose}
			onConfirm={(comment) =>
				runMutation(
					() => confirmManually({ applicationId: application._id, comment: comment ?? "" }),
					() => toast.success("Søknaden er bekreftet manuelt."),
				)
			}
		/>
	);
}

function DeclineForm({ application, runMutation, onClose }: AnswerFormProps) {
	const declineManually = useMutation(api.semesterPlanning.offers.mutations.declineManually);
	const [reason, setReason] = useState<DeclineReason>();
	const assignedDate = application.assignedDate;

	return (
		<ConfirmBox
			title="Bedriften takket nei"
			description={[
				"Bruk dette når bedriften har takket nei utenfor lenken, for eksempel på e-post.",
				assignedDate && `${capitalize(formatDay(assignedDate, "longNoYear"))} blir ledig igjen.`,
				"Du kan gjenåpne søknaden senere.",
			]
				.filter(Boolean)
				.join(" ")}
			comment={{
				label: "Hvordan takket bedriften nei?",
				requiredMessage: "Skriv hvordan bedriften takket nei.",
			}}
			confirmLabel="Marker som avslått av bedriften"
			onClose={onClose}
			onConfirm={(comment) =>
				runMutation(
					() => declineManually({ applicationId: application._id, comment: comment ?? "", reason }),
					() => {
						toast.success("Søknaden er markert som avslått av bedriften.");
					},
				)
			}
		>
			<ReasonSelect
				id="decline-reason"
				label="Årsak (valgfritt)"
				labels={DECLINE_REASON_LABELS}
				value={reason}
				onChange={setReason}
			/>
		</ConfirmBox>
	);
}

function ConfirmedMessage({
	details,
	confirmedChange,
}: Readonly<{
	details: ApplicationDetails;
	confirmedChange: ReturnType<typeof findLastStatusChange>;
}>) {
	const assignedDate = details.application.assignedDate;
	const date = assignedDate ? (
		<>
			Bekreftet <b>{formatDay(assignedDate, "longNoYear")}</b>
		</>
	) : (
		"Bekreftet"
	);
	if (!confirmedChange) return <>{date}.</>;

	const confirmedDay = formatTimestamp(confirmedChange._creationTime, "longDay");
	const confirmationVerb = confirmedChange.actor === "company" ? "godtok" : "markert som bekreftet";
	return (
		<>
			{date}, {confirmationVerb} {confirmedDay}.
		</>
	);
}

function PendingOfferLink({
	application,
	offer,
}: Readonly<{
	application: ApplicationDetails["application"];
	offer: ApplicationDetails["offers"][number];
}>) {
	const url = buildOfferUrl(offer.linkToken);
	return (
		<OfferLink
			url={url}
			email={buildOfferEmail({
				to: application.contact.email,
				contactName: application.contact.name,
				date: offer.date,
				url,
			})}
		/>
	);
}

function StatusMessage({
	details,
	context,
	companyName,
	requestedDates,
}: Readonly<{
	details: ApplicationDetails;
	context: SemesterContext;
	companyName: string;
	requestedDates: string[];
}>) {
	const { application, activity } = details;
	const assignedDate = application.assignedDate;

	switch (application.status) {
		case "applied": {
			if (assignedDate) {
				return (
					<>
						Datoen er <b>{formatDay(assignedDate, "longNoYear")}</b>. Lag tilbudet, så får du en
						lenke å sende til bedriften.
					</>
				);
			}
			const freeDates = collectFreeDates(context);
			const checked = application.availableDates.length;
			const open = application.availableDates.filter((date) => freeDates.has(date)).length;
			return (
				<>
					Ingen dato er valgt ennå. {companyName} krysset av {pluralize(checked, "dato", "datoer")},
					og {open} av dem er ledige.
				</>
			);
		}
		case "offer_sent":
			return (
				<>
					Tilbudet gjelder <b>{assignedDate ? formatDay(assignedDate, "longNoYear") : "datoen"}</b>.
					Bifrost sender det ikke, så send lenken under til {application.contact.name} fra e-posten
					din. Bedriften svarer i lenken.
				</>
			);
		case "new_date_requested": {
			const comment = findLastStatusChange(activity, "new_date_requested")?.comment;
			return (
				<>
					Bedriften ber om en annen dato
					{requestedDates.length > 0 && (
						<>
							:{" "}
							{requestedDates.map((date, index) => (
								<Fragment key={date}>
									{index > 0 && listSeparator(index, requestedDates.length)}
									<b>{formatShortDay(date)}</b>
								</Fragment>
							))}
						</>
					)}
					.{comment && ` «${comment}»`}
				</>
			);
		}
		case "confirmed":
			return (
				<ConfirmedMessage
					details={details}
					confirmedChange={findLastStatusChange(activity, "confirmed")}
				/>
			);
		default:
			return <ClosedMessage details={details} context={context} />;
	}
}

function listSeparator(index: number, length: number): string {
	return index === length - 1 ? " eller " : ", ";
}

function ClosedMessage({
	details,
	context,
}: Readonly<{ details: ApplicationDetails; context: SemesterContext }>) {
	const { application, activity } = details;
	const { status, assignedDate } = application;
	const closingChange = findLastStatusChange(activity, status);
	const freedDate =
		status !== "rejected" && assignedDate && !context.companyByDate.has(assignedDate)
			? assignedDate
			: undefined;
	const closedByName =
		closingChange && getActorName(closingChange, application, context.memberNames);

	return (
		<>
			{status === "withdrawn" ? "Arkivert" : "Avslått"}
			{closingChange &&
				` ${formatTimestamp(closingChange._creationTime, "longDay")} av ${closedByName}`}
			{closingChange?.comment ? `: «${closingChange.comment}»` : "."}
			{freedDate && (
				<>
					{" "}
					<b>{formatShortDayTitle(freedDate)} er ledig igjen.</b>
				</>
			)}
		</>
	);
}

export function WithdrawButton({
	details,
	companyName,
	disabled = false,
}: Readonly<{ details: ApplicationDetails; companyName: string; disabled?: boolean }>) {
	const { application } = details;
	const { status } = application;
	const assignedDate = application.assignedDate;
	const withdraw = useMutation(api.semesterPlanning.applications.mutations.withdraw);
	const undoableDelete = useUndoableDelete();
	const { isPending, run } = useRunMutation();

	return (
		<ConfirmButton
			trigger={
				<ActionButton
					hint="Arkiver søknaden. Du kan gjenåpne den senere."
					size="icon-sm"
					variant="ghost"
					disabled={disabled || isPending}
					aria-label="Arkiver søknad"
				>
					<Archive aria-hidden />
				</ActionButton>
			}
			title={`Arkivere søknaden fra ${companyName}?`}
			description={
				<>
					{assignedDate && isActiveStatus(status)
						? `${formatShortDayTitle(assignedDate)} blir ledig igjen. `
						: ""}
					Lenken i et tilbud som er opprettet slutter å virke, og bedriften får ikke e-post om
					dette.
					{application.eventId &&
						" Arrangementet slettes hvis det aldri har vært publisert, ellers blir det liggende upublisert uten søknaden."}{" "}
					Søknaden blir liggende som arkivert, så du kan gjenåpne den senere. Den kommer da tilbake
					som «Søkt», uten dato.
				</>
			}
			comment={{ label: "Kommentar (valgfritt)" }}
			confirmLabel="Arkiver søknaden"
			onConfirm={(comment) =>
				run(
					() =>
						undoableDelete("Søknaden er arkivert og arrangementet slettet", () =>
							withdraw({ applicationId: application._id, comment }),
						),
					(deletion) => {
						if (deletion) return;
						toast.success(
							assignedDate
								? `Søknaden er arkivert. ${formatShortDay(assignedDate)} er ledig igjen.`
								: "Søknaden er arkivert.",
						);
					},
				)
			}
		/>
	);
}
