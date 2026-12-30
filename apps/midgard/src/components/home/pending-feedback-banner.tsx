"use client";

import { Authenticated } from "@workspace/auth/convex";
import { api } from "@workspace/backend/convex/api";
import { buildUtmParams, UTM_CAMPAIGN, UTM_MEDIUM, UTM_SOURCE } from "@workspace/shared/constants";
import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { useQuery } from "convex/react";
import { useState } from "react";
import { ActionNote } from "@/components/common/action-note";

export default function PendingFeedbackBanner() {
	return (
		<Authenticated>
			<PendingFeedback />
		</Authenticated>
	);
}

function PendingFeedback() {
	const [now] = useState(Date.now);
	const pending = useQuery(api.feedback.responses.queries.listPendingFeedback, { now });
	if (!pending) return null;
	const greeting = pending.firstName ? `${pending.firstName}, vi` : "Vi";
	const href = `${getHuginUrl()}/feedback?${new URLSearchParams({
		invite: pending.inviteId,
		...buildUtmParams({
			source: UTM_SOURCE.IFI_NAVET,
			medium: UTM_MEDIUM.BANNER,
			campaign: UTM_CAMPAIGN.FEEDBACK_REMINDER,
		}),
	})}`;
	return (
		<div className="mx-4 max-w-6xl sm:mx-auto sm:w-full sm:px-6">
			<ActionNote
				message={`${greeting} ser at du ikke har svart på tilbakemeldingsskjemaet for bedriftspresentasjonen med ${pending.companyName}. Skjemaet er obligatorisk.`}
			>
				<a href={href}>Gi tilbakemelding</a>
			</ActionNote>
		</div>
	);
}
