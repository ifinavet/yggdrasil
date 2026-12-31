"use client";
import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants";
import type { PlanningAnswers } from "@workspace/shared/events/planning";
import { formatDay, formatSemesterLabel, getEventSemester } from "@workspace/shared/time";
import { Button } from "@workspace/ui/components/button";
import { CompanyLogo } from "@workspace/ui/components/company-logo";
import { EventPlanningForm } from "@workspace/ui/components/event-planning-form";
import { Heading } from "@workspace/ui/components/title";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { EmailCheckScreen } from "@/components/email-check-screen";
import { FormStatePanel } from "@/components/form-state-panel";
import { useEmailLinkToken } from "@/lib/use-email-link-token";

export function CompanyPlanning() {
	const token = useEmailLinkToken();
	if (token === undefined) return <output>Henter arrangementet …</output>;
	if (!token) return <Unavailable />;
	return <Planning key={token} token={token} />;
}
function Planning({ token }: Readonly<{ token: string }>) {
	const loadPlanning = useMutation(api.events.planning.public.get);
	const [planning, setPlanning] =
		useState<FunctionReturnType<typeof api.events.planning.public.get>>();
	const [hasLoadError, setHasLoadError] = useState(false);
	useEffect(() => {
		let isActive = true;
		void loadPlanning({ token }).then(
			(value) => {
				if (isActive) setPlanning(value);
			},
			() => {
				if (isActive) setHasLoadError(true);
			},
		);
		return () => {
			isActive = false;
		};
	}, [loadPlanning, token]);
	const resend = useMutation(api.events.planning.public.resend);
	const [submissionId, setSubmissionId] = useState(() => crypto.randomUUID());
	const [isSent, setIsSent] = useState(false);
	const [lastAnswers, setLastAnswers] = useState<PlanningAnswers>();
	if (hasLoadError)
		return (
			<FormStatePanel
				title="Kunne ikke hente skjemaet"
				body="Prøv å laste siden på nytt."
				action={<Button onClick={() => window.location.reload()}>Last inn på nytt</Button>}
			/>
		);
	if (planning === undefined) return <output>Henter arrangementet …</output>;
	if (!planning) return <Unavailable />;
	const organizerEmail = planning.organizerEmail || COMPANY_CONTACT_EMAIL;
	const contact = (
		<p className="text-sm text-muted-foreground">
			Spørsmål?{" "}
			<a className="break-words underline underline-offset-4" href={`mailto:${organizerEmail}`}>
				Kontakt {organizerEmail}
			</a>
		</p>
	);
	return (
		<div className="mx-auto w-full max-w-[65ch] py-5 sm:py-8">
			<header className="mb-8 space-y-5">
				<div className="flex items-center gap-4">
					<CompanyLogo name={planning.companyName} url={planning.logoUrl} size="xl" />
					<p className="min-w-0 text-xl font-semibold break-words">{planning.companyName}</p>
				</div>
				{!isSent && (
					<Heading as="h1" size="3xl">
						Planlegg bedriftspresentasjon
					</Heading>
				)}
				<div className="flex flex-wrap gap-3">
					<div className="rounded-lg bg-info-surface px-4 py-3 text-info-surface-foreground">
						<p className="font-semibold">
							<time dateTime={planning.eventDate}>{formatDay(planning.eventDate, "long")}</time>
						</p>
					</div>
					<div className="rounded-lg bg-info-surface px-4 py-3 text-info-surface-foreground">
						<p className="font-semibold">
							{formatSemesterLabel(getEventSemester(planning.eventStart))}
						</p>
					</div>
				</div>
				{contact}
				{!isSent && (
					<p className="rounded-lg bg-muted p-4 text-base leading-7 text-foreground">
						Send inn det dere vet nå. Etter at dere har bekreftet via e-post, kan dere bruke samme
						lenke for å endre og utfylle svarene senere.
					</p>
				)}
			</header>
			{isSent ? (
				<>
					<EmailCheckScreen
						body={`Vi har sendt en lenke til ${planning.contactEmail}. Bekreft e-posten for å sende opplysningene til Navet.`}
						onResend={() => resend({ token, submissionId })}
					/>
					<Button
						variant="ghost"
						onClick={() => {
							setIsSent(false);
							setSubmissionId(crypto.randomUUID());
						}}
					>
						Tilbake til skjemaet
					</Button>
				</>
			) : (
				<CompanyAnswers
					token={token}
					submissionId={submissionId}
					revision={planning.revision}
					initialAnswers={lastAnswers ?? planning.answers}
					capacityLimit={planning.capacityLimit}
					productId={planning.productId}
					onSent={(answers) => {
						setLastAnswers(answers);
						setIsSent(true);
					}}
				/>
			)}
			{planning.organizers.length > 0 && (
				<section className="mt-12 space-y-5" aria-labelledby="organizers-heading">
					<Heading size="lg" id="organizers-heading">
						Kontaktpersoner fra Navet
					</Heading>
					<ul className="grid gap-6 sm:grid-cols-2">
						{[...planning.organizers]
							.sort(
								(a, b) => Number(b.role === "hovedansvarlig") - Number(a.role === "hovedansvarlig"),
							)
							.map((organizer) => (
								<li key={`${organizer.role}-${organizer.email}`} className="min-w-0 space-y-1">
									<p className="text-sm text-muted-foreground">
										{organizer.role === "hovedansvarlig" ? "Hovedansvarlig" : "Medhjelper"}
									</p>
									<p className="font-semibold">{organizer.name}</p>
									{organizer.email && (
										<a
											className="text-sm break-words underline underline-offset-4"
											href={`mailto:${organizer.email}`}
										>
											{organizer.email}
										</a>
									)}
								</li>
							))}
					</ul>
				</section>
			)}
			<div className="mt-8">{contact}</div>
		</div>
	);
}
function CompanyAnswers({
	token,
	submissionId,
	revision,
	initialAnswers,
	capacityLimit,
	productId,
	onSent,
}: Readonly<{
	token: string;
	submissionId: string;
	revision: number;
	initialAnswers: PlanningAnswers;
	capacityLimit: number;
	productId?: Id<"products">;
	onSent: (answers: PlanningAnswers) => void;
}>) {
	const searchAddresses = useAction(api.jobListingOrders.addressSearch.searchAddresses);
	const submit = useMutation(api.events.planning.public.submit);
	const [openedRevision] = useState(revision);
	return (
		<EventPlanningForm
			searchAddresses={searchAddresses}
			initial={initialAnswers}
			capacityLimit={capacityLimit}
			productId={productId}
			products={useQuery(api.products.queries.listEvent) ?? []}
			onSubmit={async (answers) => {
				await submit({ token, submissionId, revision: openedRevision, answers });
				onSent(answers);
			}}
		/>
	);
}
function Unavailable() {
	return (
		<FormStatePanel
			title="Lenken er ikke tilgjengelig"
			body="Arrangementet kan være avsluttet, eller lenken kan være erstattet. Kontakt Navet for hjelp."
			action={
				<a className="underline" href={`mailto:${COMPANY_CONTACT_EMAIL}`}>
					Kontakt Navet
				</a>
			}
		/>
	);
}
export function ConfirmPlanning() {
	const token = useEmailLinkToken();
	const confirmPlanning = useMutation(api.events.planning.public.confirm);
	const [state, setState] = useState("idle");
	if (token === undefined) return null;
	if (!token) return <Unavailable />;
	if (state === "confirmed")
		return (
			<FormStatePanel
				action={null}
				title="Takk, opplysningene er bekreftet!"
				body="Bruk lenken i invitasjonen for å endre svarene senere."
			/>
		);
	if (state === "invalid" || state === "expired")
		return (
			<FormStatePanel
				action={null}
				title={state === "expired" ? "Lenken har utløpt" : "Lenken er ikke gyldig lenger"}
				body="Åpne skjemaet fra invitasjonen igjen. Send inn svarene, eller be om en ny bekreftelseslenke."
			/>
		);
	const submit = async () => {
		setState("pending");
		try {
			setState((await confirmPlanning({ token })).state);
		} catch {
			setState("error");
		}
	};

	return (
		<FormStatePanel
			title="Bekreft opplysningene"
			body="Klikk nedenfor for å bekrefte opplysningene dere sendte inn til Navet."
			action={
				<Button size="lg" disabled={state === "pending"} onClick={() => void submit()}>
					{state === "pending" ? "Bekrefter …" : "Bekreft opplysningene"}
				</Button>
			}
			quiet={
				state === "error" ? <p role="alert">Kunne ikke bekrefte nå. Prøv igjen.</p> : undefined
			}
		/>
	);
}
