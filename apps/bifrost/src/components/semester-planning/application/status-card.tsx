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
import { capitalize } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { Note } from "@workspace/ui/components/note";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";
import { useUndoableDelete } from "@workspace/ui/hooks/use-undoable-delete";
import { useMutation } from "convex/react";
import { Archive, Link2, type LucideIcon } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import { toast } from "sonner";
import { formatMoment, formatShortDay, formatShortDayTitle } from "../format";
import { buildOfferEmail, buildOfferUrl, OfferLink } from "../offer-link";
import { StatusIcon } from "../status-badge";
import { AssignDateDialog, useAssignDate } from "./assign-date-dialog";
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

type Dialog = "assign" | "reject" | "confirm" | "decline" | null;

export function StatusCard({
	details,
	context,
	companyName,
}: Readonly<{ details: ApplicationDetails; context: SemesterContext; companyName: string }>) {
	const { application, offers } = details;
	const { status } = application;

	const [dialog, setDialog] = useState<Dialog>(null);
	const [rejectionReason, setRejectionReason] = useState<RejectionReason>();

	const sendOffer = useMutation(api.semesterPlanning.offers.mutations.sendOffer);
	const confirmManually = useMutation(api.semesterPlanning.offers.mutations.confirmManually);
	const reject = useMutation(api.semesterPlanning.applications.mutations.reject);
	const reopen = useMutation(api.semesterPlanning.applications.mutations.reopen);
	const { pending, run } = useRunMutation();
	const { assign, pending: assigning } = useAssignDate(application, companyName);

	const offer = findLatestOffer(offers);
	const requestedDates = getRequestedDates(application, offer);

	const canAssign = canAssignDate(application, context.semester);
	const isSemesterClosed = context.semester.status === "closed";
	const assigned = application.assignedDate;

	const act = (
		label: string,
		onClick: () => void,
		variant: "default" | "outline" | "ghost",
		Icon?: LucideIcon,
	) => (
		<Button
			key={label}
			size="sm"
			variant={variant}
			disabled={pending || assigning}
			onClick={onClick}
		>
			{Icon && <Icon />}
			{label}
		</Button>
	);
	const withdrawButton = (
		<WithdrawButton
			key="withdraw"
			details={details}
			companyName={companyName}
			disabled={pending || assigning}
		/>
	);
	const rejectButton = act("Avslå", () => setDialog("reject"), "outline");
	const declineButton = act("Bedriften takket nei", () => setDialog("decline"), "outline");

	let actions: (ReactNode | false)[];
	switch (status) {
		case "applied":
			actions = assigned
				? [
						!isSemesterClosed &&
							act(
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
						!isSemesterClosed && act("Fjern dato", () => void assign(null), "outline"),
						withdrawButton,
					]
				: [
						canAssign && act("Velg dato", () => setDialog("assign"), "default"),
						rejectButton,
						withdrawButton,
					];
			break;
		case "offer_sent":
			actions = [
				act("Marker som bekreftet", () => setDialog("confirm"), "outline"),
				canAssign && act("Endre dato", () => setDialog("assign"), "outline"),
				declineButton,
				withdrawButton,
			];
			break;
		case "new_date_requested":
			actions = [
				canAssign && act("Velg ny dato", () => setDialog("assign"), "default"),
				declineButton,
				rejectButton,
				act("Marker som bekreftet", () => setDialog("confirm"), "outline"),
				withdrawButton,
			];
			break;
		case "confirmed":
			actions = [
				canAssign && act("Flytt dato", () => setDialog("assign"), "outline"),
				withdrawButton,
			];
			break;
		default:
			actions = [
				act(
					"Gjenåpne",
					() =>
						void run(
							() => reopen({ applicationId: application._id }),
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

				{status === "offer_sent" && offer?.status === "pending" && (
					<PendingOfferLink application={application} offer={offer} />
				)}

				{canAssign && (
					<AssignDateDialog
						open={dialog === "assign"}
						onOpenChange={(open) => setDialog(open ? "assign" : null)}
						application={application}
						companyName={companyName}
						context={context}
						requestedDates={requestedDates}
					/>
				)}

				<ConfirmDialog
					open={dialog === "reject"}
					onOpenChange={(open) => {
						if (!open) setRejectionReason(undefined);
						setDialog(open ? "reject" : null);
					}}
					title={`Avslå søknaden fra ${companyName}?`}
					description="Bedriften får ikke e-post om dette. Et tilbud som er opprettet, slutter å virke. Du kan gjenåpne søknaden senere."
					comment={{ label: "Kommentar (valgfritt)" }}
					confirmLabel="Avslå søknaden"
					destructive
					onConfirm={(comment) =>
						run(
							() => reject({ applicationId: application._id, comment, reason: rejectionReason }),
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
						value={rejectionReason}
						onChange={setRejectionReason}
					/>
				</ConfirmDialog>

				<ConfirmDialog
					open={dialog === "confirm"}
					onOpenChange={(open) => setDialog(open ? "confirm" : null)}
					title="Marker som bekreftet"
					description={[
						"Bruk dette når bedriften har svart ja utenfor lenken, for eksempel på e-post.",
						assigned && `${capitalize(formatDay(assigned, "longNoYear"))} blir bekreftet og låst.`,
					]
						.filter(Boolean)
						.join(" ")}
					comment={{
						label: "Hvordan bekreftet bedriften?",
						requiredMessage: "Skriv hvordan bedriften bekreftet.",
					}}
					confirmLabel="Marker som bekreftet"
					onConfirm={(comment) =>
						run(
							() => confirmManually({ applicationId: application._id, comment: comment ?? "" }),
							() => toast.success("Søknaden er bekreftet manuelt."),
						)
					}
				/>

				<DeclineDialog
					application={application}
					open={dialog === "decline"}
					onOpenChange={(open) => setDialog(open ? "decline" : null)}
				/>
			</PanelBody>
		</Panel>
	);
}

function DeclineDialog({
	application,
	open,
	onOpenChange,
}: Readonly<{
	application: ApplicationDetails["application"];
	open: boolean;
	onOpenChange: (open: boolean) => void;
}>) {
	const declineManually = useMutation(api.semesterPlanning.offers.mutations.declineManually);
	const { run } = useRunMutation();
	const [reason, setReason] = useState<DeclineReason>();
	const assigned = application.assignedDate;

	return (
		<ConfirmDialog
			open={open}
			onOpenChange={(next) => {
				if (!next) setReason(undefined);
				onOpenChange(next);
			}}
			title="Bedriften takket nei"
			description={[
				"Bruk dette når bedriften har takket nei utenfor lenken, for eksempel på e-post.",
				assigned && `${capitalize(formatDay(assigned, "longNoYear"))} blir ledig igjen.`,
				"Du kan gjenåpne søknaden senere.",
			]
				.filter(Boolean)
				.join(" ")}
			comment={{
				label: "Hvordan takket bedriften nei?",
				requiredMessage: "Skriv hvordan bedriften takket nei.",
			}}
			confirmLabel="Marker som avslått av bedriften"
			onConfirm={(comment) =>
				run(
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
		</ConfirmDialog>
	);
}

function ConfirmedMessage({
	details,
	confirmedChange,
}: Readonly<{
	details: ApplicationDetails;
	confirmedChange: ReturnType<typeof findLastStatusChange>;
}>) {
	const assigned = details.application.assignedDate;
	const date = assigned ? (
		<>
			Bekreftet <b>{formatDay(assigned, "longNoYear")}</b>
		</>
	) : (
		"Bekreftet"
	);
	if (!confirmedChange) return <>{date}.</>;

	const confirmedDay = formatMoment(confirmedChange._creationTime, "longDay");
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
	const assigned = application.assignedDate;

	switch (application.status) {
		case "applied": {
			if (assigned) {
				return (
					<>
						Datoen er <b>{formatDay(assigned, "longNoYear")}</b>. Lag tilbudet, så får du en lenke å
						sende til bedriften.
					</>
				);
			}
			const free = collectFreeDates(context);
			const checked = application.availableDates.length;
			const open = application.availableDates.filter((date) => free.has(date)).length;
			const dates = checked === 1 ? "dato" : "datoer";
			return (
				<>
					Ingen dato er valgt ennå. {companyName} krysset av {checked} {dates}, og {open} av dem er
					ledige.
				</>
			);
		}
		case "offer_sent":
			return (
				<>
					Tilbudet gjelder <b>{assigned ? formatDay(assigned, "longNoYear") : "datoen"}</b>. Bifrost
					sender det ikke, så send lenken under til {application.contact.name} fra e-posten din.
					Bedriften svarer i lenken.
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
		status !== "rejected" && assignedDate && !context.takenBy.has(assignedDate)
			? assignedDate
			: undefined;
	const closerName = closingChange && getActorName(closingChange, application, context.memberNames);

	return (
		<>
			{status === "withdrawn" ? "Arkivert" : "Avslått"}
			{closingChange && ` ${formatMoment(closingChange._creationTime, "longDay")} av ${closerName}`}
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
	const assigned = application.assignedDate;
	const withdraw = useMutation(api.semesterPlanning.applications.mutations.withdraw);
	const undoableDelete = useUndoableDelete();
	const { pending, run } = useRunMutation();
	const [open, setOpen] = useState(false);

	return (
		<>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						size="icon-sm"
						variant="ghost"
						disabled={disabled || pending}
						onClick={() => setOpen(true)}
						aria-label="Arkiver søknad"
					>
						<Archive aria-hidden />
					</Button>
				</TooltipTrigger>
				<TooltipContent>Arkiver søknaden. Du kan gjenåpne den senere.</TooltipContent>
			</Tooltip>
			<ConfirmDialog
				open={open}
				onOpenChange={setOpen}
				title={`Arkivere søknaden fra ${companyName}?`}
				description={
					<>
						{assigned && isActiveStatus(status)
							? `${formatShortDayTitle(assigned)} blir ledig igjen. `
							: ""}
						Lenken i et tilbud som er opprettet slutter å virke, og bedriften får ikke e-post om
						dette.
						{application.eventId &&
							" Arrangementet slettes hvis det aldri har vært publisert, ellers blir det liggende upublisert uten søknaden."}{" "}
						Søknaden blir liggende som arkivert, så du kan gjenåpne den senere. Den kommer da
						tilbake som «Søkt», uten dato.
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
								assigned
									? `Søknaden er arkivert. ${formatShortDay(assigned)} er ledig igjen.`
									: "Søknaden er arkivert.",
							);
						},
					)
				}
			/>
		</>
	);
}
