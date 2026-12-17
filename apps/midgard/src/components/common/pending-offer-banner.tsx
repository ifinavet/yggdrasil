"use client";

import { Authenticated, Unauthenticated } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { huginUrl } from "@workspace/shared/constants/hugin-url";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { ActionButton } from "@workspace/ui/components/action-button";
import { Button } from "@workspace/ui/components/button";
import { Note } from "@workspace/ui/components/note";
import { useQuery } from "convex/react";
import { ArrowRight, Info } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

export default function PendingOfferBanner() {
	return (
		<>
			<Unauthenticated>
				<PublicAdmissionsBanner />
			</Unauthenticated>
			<Authenticated>
				<AdmissionsBanner />
				<PendingOffers />
			</Authenticated>
		</>
	);
}

function useAdmissionsRefresh(
	period: { applicationStartAt: number; applicationEndAt: number } | null | undefined,
	now: number,
	setNow: (value: number) => void,
) {
	useEffect(() => {
		if (!period) return;
		const boundary =
			now < period.applicationStartAt ? period.applicationStartAt : period.applicationEndAt + 1;
		if (boundary <= now) return;
		const timer = window.setTimeout(
			() => setNow(Date.now()),
			Math.min(boundary - now, 2_147_483_647),
		);
		return () => window.clearTimeout(timer);
	}, [now, period, setNow]);
}

function PublicAdmissionsBanner() {
	const [now, setNow] = useState(() => Date.now());
	const applicationWindow = useQuery(api.admissions.queries.openApplicationWindow, { now });
	useAdmissionsRefresh(applicationWindow, now, setNow);
	if (!applicationWindow) return null;
	return <AdmissionsNote />;
}

function AdmissionsBanner() {
	const [now, setNow] = useState(() => Date.now());
	const context = useQuery(api.admissions.queries.applicationContext, { now });
	const period = context?.period;
	useAdmissionsRefresh(period, now, setNow);
	if (context?.application?.status === "submitted") return <AdmissionsNote submitted />;
	if (!period || period.hidden || !context?.isOpen) return null;
	return <AdmissionsNote />;
}

function AdmissionsNote({ submitted = false }: Readonly<{ submitted?: boolean }>) {
	return (
		<div className="mx-auto mb-6 w-full max-w-6xl px-4 sm:px-6">
			<section
				aria-label="Opptak i Navet"
				className="flex flex-col gap-4 rounded-2xl bg-(--navet-blue) px-6 py-5 text-white sm:flex-row sm:items-center sm:justify-between sm:px-8 sm:py-6"
			>
				<div className="grid gap-1">
					<h2 className="text-xl font-semibold tracking-tight sm:text-2xl">
						{submitted ? "Du har søkt om å bli med i Navet" : "Bli med i Navet!"}
					</h2>
					<p className="max-w-prose text-sm leading-relaxed text-pretty sm:text-base">
						{submitted
							? "Se status, finn intervjutiden din eller gjør endringer i søknaden."
							: "Bli kjent med flere på IFI og lag arrangementer for medstudentene dine. Vi vil ha deg med på laget!"}
					</p>
				</div>
				<ActionButton
					hint={
						submitted
							? "Åpne søknaden i Hugin for å se status og administrere intervjuet."
							: "Åpne søknadsskjemaet i Hugin."
					}
					asChild
					size="lg"
					className="focus-visible:ring-primary-foreground shrink-0 self-start rounded-full bg-white px-6 font-semibold text-(--navet-blue) hover:bg-white/90 sm:self-auto"
				>
					<Link href={`${huginUrl()}/admissions`}>
						{submitted ? "Administrer søknaden" : "Søk nå"}
						<ArrowRight aria-hidden />
					</Link>
				</ActionButton>
			</section>
		</div>
	);
}

function PendingOffers() {
	const offers = useQuery(api.events.registrations.queries.myPendingOffers);
	if (!offers?.length) return null;
	return (
		<div className="mx-4 mb-6 flex max-w-6xl flex-col gap-3 sm:mx-auto sm:w-full sm:px-6">
			{offers.map((offer) => (
				<Note
					key={offer.registrationId}
					tone="warn"
					icon={Info}
					role="status"
					className="bg-warning-surface text-warning-surface-foreground sm:items-center sm:[&>svg]:mt-0"
				>
					<div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
						<p>
							{`Du har fått tilbud om plass på ${offer.title}. Svar innen ${formatOsloDate(offer.answerBy, DATE_PATTERNS.dateTime)}.`}
						</p>
						<Button size="sm" asChild className="self-start sm:self-auto">
							<Link href={`/events/${offer.eventId}/registration/${offer.registrationId}`}>
								Svar på tilbudet
							</Link>
						</Button>
					</div>
				</Note>
			))}
		</div>
	);
}
