"use client";

import { Authenticated, Unauthenticated } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import { useQuery } from "convex/react";
import Link from "next/link";
import { ActionNote } from "./action-note";
import { AdmissionsBanner, PublicAdmissionsBanner } from "./admissions-banner";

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

function PendingOffers() {
	const offers = useQuery(api.events.registrations.queries.listPendingOffers);
	if (!offers?.length) return null;
	return (
		<div className="mx-4 mb-6 flex max-w-6xl flex-col gap-3 sm:mx-auto sm:w-full sm:px-6">
			{offers.map((offer) => (
				<ActionNote
					key={offer.registrationId}
					message={`Du har fått tilbud om plass på ${offer.title}. Svar innen ${formatOsloDate(offer.answerBy, DATE_PATTERNS.dateTime)}.`}
				>
					<Link href={`/events/${offer.eventId}/registration/${offer.registrationId}`}>
						Svar på tilbudet
					</Link>
				</ActionNote>
			))}
		</div>
	);
}
