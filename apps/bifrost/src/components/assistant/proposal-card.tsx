"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ChangeCard } from "@workspace/ui/components/change-card";
import { Note } from "@workspace/ui/components/note";
import { useMutation, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";

const StraffepilsButton = dynamic(
	() => import("./straffepils-button").then((module) => module.StraffepilsButton),
	{ ssr: false, loading: () => <div className="h-12.5 max-w-84 flex-1" /> },
);

export type ProposalId = Id<"assistantProposals">;

export function ProposalCard({ proposalId }: Readonly<{ proposalId: ProposalId }>) {
	const proposal = useQuery(api.assistant.proposals.get, { proposalId });
	const confirm = useMutation(api.assistant.proposals.confirm);
	const cancel = useMutation(api.assistant.proposals.cancel);
	const undoStraffepils = useMutation(api.assistant.proposals.undoStraffepils);
	const [isSaving, setIsSaving] = useState(false);
	const [problem, setProblem] = useState<string>();

	if (!proposal) return null;
	const {
		card: { title, changes, path },
		status,
		isOutdated,
		isStraffepils,
	} = proposal;

	async function sendResponse(send: typeof confirm) {
		setIsSaving(true);
		setProblem(undefined);
		try {
			await send({ proposalId });
		} catch (error) {
			setProblem(getConvexErrorMessage(error, "Noe gikk galt. Prøv igjen."));
		} finally {
			setIsSaving(false);
		}
	}

	return (
		<ChangeCard title={title} changes={changes}>
			{status === "open" && isOutdated && (
				<Note tone="warn" role="status">
					Noe er endret. Se over på nytt.
				</Note>
			)}
			{problem && (
				<Note tone="bad" role="alert">
					{problem}
				</Note>
			)}
			{status === "open" && (
				<div className={isStraffepils ? "flex items-center gap-5 py-3" : "flex flex-wrap gap-2"}>
					{isStraffepils ? (
						<StraffepilsButton isDisabled={isSaving} onGive={() => sendResponse(confirm)} />
					) : (
						<Button size="sm" disabled={isSaving} onClick={() => sendResponse(confirm)}>
							Bekreft
						</Button>
					)}
					<Button
						variant="outline"
						size="sm"
						disabled={isSaving}
						onClick={() => sendResponse(cancel)}
					>
						Avbryt
					</Button>
				</div>
			)}
			{status === "done" && (
				<Note
					tone="ok"
					role="status"
					action={
						<>
							{isStraffepils && (
								<Button
									variant="outline"
									size="sm"
									disabled={isSaving}
									onClick={() => sendResponse(undoStraffepils)}
								>
									Angre
								</Button>
							)}
							<Button asChild variant="outline" size="sm">
								<Link href={path}>Åpne</Link>
							</Button>
						</>
					}
				>
					{isStraffepils ? "Straffepils gitt" : "Lagret"}
				</Note>
			)}
			{(status === "cancelled" || status === "superseded") && (
				<output className="text-muted-foreground">Avbrutt</output>
			)}
		</ChangeCard>
	);
}
