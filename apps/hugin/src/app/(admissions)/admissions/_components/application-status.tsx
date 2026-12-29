"use client";

import { api } from "@workspace/backend/convex/api";
import {
	buildInterviewCalendarUrl,
	buildRoomUrl,
	IFI_ADDRESS,
	IFI_MAP_URL,
} from "@workspace/shared/admissions";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { Heading } from "@workspace/ui/components/title";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import { Check } from "lucide-react";
import { useState } from "react";

import type { InitialApplication, Period } from "./application";
export function ApplicationStatus({
	application,
	period,
	isApplicationWindowClosed,
}: Readonly<{
	application: NonNullable<InitialApplication>;
	period: Period;
	isApplicationWindowClosed: boolean;
}>) {
	const withdraw = useMutation(api.admissions.mutations.withdrawApplication);
	const [withdrawing, setWithdrawing] = useState(false);
	const [reopening, setReopening] = useState(false);
	const reopen = useMutation(api.admissions.mutations.reopenApplication);
	const cancelInterview = useMutation(api.admissions.mutations.cancelInterview);
	const respondToOffer = useMutation(api.admissions.mutations.respondToOffer);
	const { pending: busy, error: message, run } = useAsyncAction();
	const [confirmation, setConfirmation] = useState<"cancel" | "accept" | "decline" | null>(null);

	function onReopen() {
		return run(
			() => reopen({ periodId: period._id, expectedRevision: application.revision }),
			undefined,
			"Søknaden kunne ikke åpnes for endring.",
		);
	}

	function onCancelInterview() {
		return run(
			() =>
				cancelInterview({
					applicationId: application._id,
					expectedRevision: application.revision,
					idempotencyKey: crypto.randomUUID(),
				}),
			undefined,
			"Intervjuet kunne ikke avlyses. Prøv igjen.",
		);
	}

	function onReply(accept: boolean) {
		return run(
			() =>
				respondToOffer({
					periodId: period._id,
					accept,
					expectedRevision: application.revision,
				}),
			undefined,
			"Svaret ditt kunne ikke lagres. Prøv igjen.",
		);
	}

	function renderStatus() {
		if (application.offerStatus === "expired")
			return (
				<ApplicationNotice title="Svarfristen er passert">
					<p>Fristen for å svare på tilbudet har gått ut. Tilbudet er ikke lenger tilgjengelig.</p>
				</ApplicationNotice>
			);
		if (application.offerStatus === "pending")
			return (
				<ApplicationNotice title="Du har fått tilbud om plass i Navet!">
					<p>
						Gratulerer! 🎉 Vi har lyst til å ha deg med
						{application.offerGroup ? ` i ${application.offerGroup}` : " på laget"}. Vi håper du
						takker ja!
					</p>
					{application.offerDeadline && (
						<p>Svarfrist: {formatOsloDate(application.offerDeadline, DATE_PATTERNS.dateTime)}.</p>
					)}
					<div className="flex flex-wrap gap-3">
						<ActionButton
							hint="Se hva som skjer når du takker ja, og bekreft svaret."
							disabled={busy}
							onClick={() => setConfirmation("accept")}
						>
							Takk ja
						</ActionButton>
						<ActionButton
							hint="Du får bekrefte før du gir fra deg plassen."
							variant="outline"
							disabled={busy}
							onClick={() => setConfirmation("decline")}
						>
							Takk nei
						</ActionButton>
					</div>
				</ApplicationNotice>
			);
		if (application.offerStatus === "accepted")
			return (
				<ApplicationNotice title="Du har takket ja til plassen">
					<p>
						Vi er veldig glade for å ha deg med i Navet. Du har plassen din i foreningen så lenge du
						vil 💙
					</p>
					<p>Du får en e-post med informasjon om Navet-kontoen din når den er klar.</p>
				</ApplicationNotice>
			);
		if (application.offerStatus === "declined")
			return (
				<ApplicationNotice title="Takk for at du ga beskjed">
					<p>Vi har mottatt svaret ditt.</p>
				</ApplicationNotice>
			);
		if (application.decisionSentAt && application.decision === "rejected")
			return (
				<ApplicationNotice title="Takk for at du søkte">
					<p>Opptaket er ferdig for denne gangen.</p>
				</ApplicationNotice>
			);
		if (application.interview)
			return (
				<ApplicationNotice title="Intervjutiden er bekreftet">
					<p>{formatOsloDate(application.interview.startAt, DATE_PATTERNS.dateTime)}</p>
					<p>
						Institutt for informatikk (IFI),{" "}
						<a className="underline" href={IFI_MAP_URL} target="_blank" rel="noreferrer">
							{IFI_ADDRESS}
						</a>
					</p>
					<p>
						Møterom:{" "}
						<a
							href={buildRoomUrl(application.interview.room)}
							target="_blank"
							rel="noreferrer"
							className="text-primary underline underline-offset-4"
						>
							{application.interview.room}
						</a>
					</p>
					<p>
						Har du allerede fått invitasjonen i kalenderen, trenger du ikke legge den til på nytt.
					</p>
					<ActionButton
						hint="Åpne Google Kalender med tid, sted og lenke til søknaden. Velg Lagre der."
						asChild
					>
						<a
							href={buildInterviewCalendarUrl(application.interview)}
							target="_blank"
							rel="noreferrer"
						>
							Legg til i Google Kalender
						</a>
					</ActionButton>
					<ActionButton
						hint="Du får bekrefte før intervjuet avlyses. Søknaden blir stående."
						variant="outline"
						disabled={busy}
						onClick={() => setConfirmation("cancel")}
					>
						Avlys intervjuet
					</ActionButton>
				</ApplicationNotice>
			);
		if (application.interviewStatus === "cancelled")
			return (
				<ApplicationNotice title="Intervjuet er avlyst">
					<p>Intervjutiden din er avlyst.</p>
				</ApplicationNotice>
			);
		return (
			<ApplicationNotice title="Søknaden din er sendt">
				<p>Søknaden din er lagret.</p>
				{application.canWithdraw && !isApplicationWindowClosed && !application.interviewStatus && (
					<ActionButton
						hint="Se hva som skjer før du gjør søknaden om til et utkast."
						variant="outline"
						disabled={busy}
						onClick={() => setReopening(true)}
					>
						Rediger søknaden
					</ActionButton>
				)}
			</ApplicationNotice>
		);
	}
	const cancel = confirmation === "cancel";
	const verb = confirmation === "accept" ? "ja" : "nei";
	return (
		<>
			{renderStatus()}
			<ConfirmDialog
				open={reopening}
				onOpenChange={setReopening}
				title="Åpne søknaden for endring?"
				description="Søknaden blir et utkast og er ikke lenger med i opptaket. Du må sende inn på nytt før fristen for å bli vurdert."
				confirmLabel="Gjør om til utkast"
				confirmHint="Fjern søknaden fra vurdering frem til du sender den inn igjen."
				cancelLabel="Behold innsendt søknad"
				error={message}
				onConfirm={onReopen}
			/>
			{application.canWithdraw && (
				<div className="mx-auto max-w-xl pb-12">
					<ActionButton
						hint="Les hva som skjer og bekreft før du trekker søknaden."
						variant="outline"
						onClick={() => setWithdrawing(true)}
						disabled={busy}
					>
						Trekk søknaden
					</ActionButton>
					<ConfirmDialog
						confirmHint="Trekk søknaden og avlys et eventuelt intervju."
						open={withdrawing}
						onOpenChange={setWithdrawing}
						title="Trekke søknaden?"
						description={
							isApplicationWindowClosed
								? "Du blir tatt ut av opptaket og et eventuelt intervju blir avlyst. Søknadsfristen er ute, så du kan ikke søke på nytt."
								: "Du blir tatt ut av opptaket og et eventuelt intervju blir avlyst. Du kan søke på nytt før søknadsfristen."
						}
						destructive
						confirmLabel="Ja, trekk søknaden"
						cancelLabel="Behold søknaden"
						error={message}
						onConfirm={() =>
							run(
								() =>
									withdraw({
										applicationId: application._id,
										expectedRevision: application.revision,
									}),
								undefined,
								"Kunne ikke trekke søknaden.",
							)
						}
					/>
				</div>
			)}
			{message && confirmation === null && <p role="alert">{message}</p>}
			<ConfirmDialog
				confirmHint={
					cancel
						? "Avlys bare intervjuet. Søknaden blir stående."
						: `Registrer at du takker ${verb} til plassen.`
				}
				open={confirmation !== null}
				onOpenChange={(open) => {
					if (!open) setConfirmation(null);
				}}
				title={cancel ? "Avlyse intervjuet?" : `Takke ${verb} til plassen?`}
				description={
					cancel
						? "Intervjutiden blir avlyst når du bekrefter. Søknaden din blir stående. Du får ikke automatisk en ny intervjutid hvis du avlyser."
						: `Når du bekrefter, registrerer vi at du takker ${verb}.`
				}
				confirmLabel={cancel ? "Ja, avlys intervjuet" : `Bekreft at jeg takker ${verb}`}
				cancelLabel={cancel ? "Behold intervjuet" : "Tilbake"}
				error={message}
				onConfirm={() => (cancel ? onCancelInterview() : onReply(confirmation === "accept"))}
			/>
		</>
	);
}

export function ApplicationNotice({
	title,
	children,
}: Readonly<{ title: string; children: React.ReactNode }>) {
	return (
		<section className="mx-auto max-w-xl py-16">
			<Check className="mb-4 size-7 text-primary" aria-hidden />
			<Heading as="h1" size="3xl">
				{title}
			</Heading>
			<div className="mt-4 flex flex-col items-start gap-3 text-base leading-relaxed">
				{children}
			</div>
		</section>
	);
}
