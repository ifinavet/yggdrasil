"use client";
import { api } from "@workspace/backend/convex/api";
import { ActionButton } from "@workspace/ui/components/action-button";
import type { FunctionReturnType } from "convex/server";

type Job = NonNullable<
	FunctionReturnType<typeof api.admissions.queries.adminOverview>
>["jobs"][number];

import { Callout } from "@workspace/ui/components/products/callout";
import { useAsyncAction } from "@workspace/ui/hooks/use-async-action";
import { useMutation } from "convex/react";
import type { Candidate } from "./model";

const jobLabels: Record<Job["kind"], string> = {
	publish: "Intervjuinvitasjon",
	send_decision: "Svar på søknad",
	cancel_interview: "Avlysning",
	offer_declined: "Avslått tilbud",
	archive_channel: "Arkivering av Slack-kanal",
	sync_channel: "Synkronisering av Slack-medlemmer",
	remind_3d: "Påminnelse før intervju",
	remind_1d: "Påminnelse dagen før",
	delivery_failure: "Varsel om mislykket e-post",
};

export function DeliveryStatus({
	candidates,
	jobs,
	closing,
}: Readonly<{
	candidates: Candidate[];
	jobs: Job[];
	closing: boolean;
}>) {
	const retry = useMutation(api.admissions.delivery.workflow.retry);
	const { pending: retrying, error, run } = useAsyncAction();
	const failures = jobs
		.filter((job) => job.state === "failed")
		.map((job) => ({
			job,
			candidate: candidates.find((row) => row._id === job.applicationId),
		}));
	const active = jobs.filter((job) => job.state === "inProgress" && job.dueAt <= Date.now());

	return (
		<>
			{error && (
				<div role="alert">
					<Callout tone="danger">{error}</Callout>
				</div>
			)}
			{closing && (
				<Callout>
					Opptaket avsluttes. Kalenderavtaler ryddes, Slack-kanalen arkiveres og søknadsdata
					slettes.
				</Callout>
			)}
			{!closing && active.length > 0 && <Callout>{active.length} utsendinger behandles.</Callout>}
			{failures.map(({ job, candidate }) => (
				<Callout
					key={job._id}
					tone="danger"
					action={
						<ActionButton
							hint="Prøv den mislykkede oppgaven på nytt."
							variant="outline"
							disabled={retrying}
							onClick={() =>
								void run(
									() => retry({ idempotencyKey: job.idempotencyKey }),
									undefined,
									"Kunne ikke prøve på nytt.",
								)
							}
						>
							Prøv igjen
						</ActionButton>
					}
				>
					<strong>{jobLabels[job.kind]}</strong>
					{candidate && (
						<p className="break-all">
							{candidate.name} ({candidate.email})
						</p>
					)}
					{job.kind === "send_decision" && candidate && !candidate.decisionSentAt && (
						<p>Vedtaket er ennå ikke synlig i Hugin.</p>
					)}
					<p>Handlingen feilet. Prøv igjen eller følg opp manuelt.</p>
				</Callout>
			))}
		</>
	);
}
