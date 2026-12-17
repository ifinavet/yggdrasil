"use client";
import { api } from "@workspace/backend/convex/api";
import { formatOsloDate } from "@workspace/shared/time";
import { useQuery } from "convex/react";
import Link from "next/link";
import type { Candidate } from "../model";

const subjects = {
	offer: "Tilbud",
	rejection: "Avslag",
	cancelled: "Avlysning",
	interview_invite: "Intervju",
	reminder_3d: "Påminnelse tre dager før",
	reminder_1d: "Påminnelse dagen før",
};
const statuses = {
	queued: "I kø",
	sent: "Sendt",
	delivered: "Levert",
	failed: "Feilet",
	bounced: "Avvist",
	delayed: "Forsinket",
	complained: "Merket som søppelpost",
};

export function CandidateProgress({ candidate }: Readonly<{ candidate: Candidate }>) {
	const progress = useQuery(api.admissions.queries.candidateProgress, {
		applicationId: candidate._id,
	});
	const account = progress?.account;
	return (
		<div className="grid gap-2 text-sm">
			{candidate.reviewedWorkspaceEmail && (
				<p>
					{candidate.reviewedGroup
						? `Tilbud i ${candidate.reviewedGroup}`
						: "Tilbud uten arbeidsgruppe"}{" "}
					({candidate.reviewedWorkspaceEmail})
				</p>
			)}
			{candidate.offerDeadline && (
				<p>Svarfrist {formatOsloDate(candidate.offerDeadline, "dd.MM.yyyy HH:mm")}</p>
			)}
			{candidate.onboardingStartedAt && (
				<p>
					{account?.stage === "active" ? "Kontoen er aktiv. " : ""}
					{account?.welcomeSentAt
						? `Velkomstmelding lagt i kø ${formatOsloDate(account.welcomeSentAt, "dd.MM.yyyy HH:mm")}`
						: "Velkomstmelding ikke sendt."}{" "}
					{account?.failed && "Kontoen trenger oppfølging. "}
					<Link href="/organization">Følg opp i Organisasjon</Link>
				</p>
			)}
			{progress?.messages.length ? (
				<details>
					<summary className="cursor-pointer">
						E-posthistorikk ({progress.messages.length} siste)
					</summary>
					<ul className="grid gap-2 py-2">
						{progress.messages.map((message) => (
							<li key={message._id}>
								{formatOsloDate(message._creationTime, "dd.MM HH:mm")} {subjects[message.kind]},{" "}
								{statuses[message.status]}
								{message.error && <p>{message.error}</p>}
							</li>
						))}
					</ul>
				</details>
			) : null}
		</div>
	);
}
