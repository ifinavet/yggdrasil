"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { PROPOSAL_TEXTS, UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ChangeCard } from "@workspace/ui/components/change-card";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { useMutation, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useState } from "react";

const StraffepilsButton = dynamic(
	() => import("./straffepils-button").then((module) => module.StraffepilsButton),
	{ ssr: false, loading: () => <div className="h-12.5 max-w-84 flex-1" /> },
);

export type ProposalId = Id<"assistantProposals">;

export function ProposalCard({ proposalId }: Readonly<{ proposalId: ProposalId }>) {
	const proposal = useQuery(api.assistant.proposals.get, { proposalId });
	const confirm = useMutation(api.assistant.proposals.confirm);
	const cancel = useMutation(api.assistant.proposals.cancel);
	const undo = useMutation(api.assistant.proposals.undo);
	const [isSaving, setIsSaving] = useState(false);
	const [isUndoOpen, setIsUndoOpen] = useState(false);
	const [problem, setProblem] = useState<string>();

	useEffect(() => {
		if (!isUndoOpen) return;
		const timer = setTimeout(() => setIsUndoOpen(false), UNDO_WINDOW_MS);
		return () => clearTimeout(timer);
	}, [isUndoOpen]);

	if (proposal === undefined)
		return (
			<LoadingRegion label="Laster forslaget">
				<CardSkeleton />
			</LoadingRegion>
		);
	if (!proposal) return null;
	const {
		card: { title, changes, path },
		status,
		isOutdated,
		isStraffepils,
		undoDeadline,
	} = proposal;
	const canUndo = isStraffepils || (undoDeadline !== undefined && isUndoOpen);

	async function sendResponse(send: typeof confirm) {
		setIsSaving(true);
		setProblem(undefined);
		try {
			await send({ proposalId });
			setIsUndoOpen(send === confirm);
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
					{PROPOSAL_TEXTS.outdated}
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
							{PROPOSAL_TEXTS.confirm}
						</Button>
					)}
					<Button
						variant="outline"
						size="sm"
						disabled={isSaving}
						onClick={() => sendResponse(cancel)}
					>
						{PROPOSAL_TEXTS.cancel}
					</Button>
				</div>
			)}
			{status === "done" && (
				<Note
					tone="ok"
					role="status"
					action={
						<>
							{canUndo && (
								<Button
									variant="outline"
									size="sm"
									disabled={isSaving}
									onClick={() => sendResponse(undo)}
								>
									{PROPOSAL_TEXTS.undo}
								</Button>
							)}
							<Button asChild variant="outline" size="sm">
								<Link href={path}>Åpne</Link>
							</Button>
						</>
					}
				>
					{isStraffepils ? PROPOSAL_TEXTS.straffepilsGiven : PROPOSAL_TEXTS.saved}
				</Note>
			)}
			{(status === "cancelled" || status === "superseded") && (
				<output className="text-muted-foreground">{PROPOSAL_TEXTS.cancelled}</output>
			)}
		</ChangeCard>
	);
}
