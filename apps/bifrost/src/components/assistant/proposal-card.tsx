"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { PROPOSAL_TEXTS, UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ChangeCard } from "@workspace/ui/components/change-card";
import { ConfirmForm } from "@workspace/ui/components/confirm-form";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { UndoLabel } from "@workspace/ui/components/undo-label";
import { Countdown } from "@workspace/ui/components/undo-toast";
import { useMutation, useQuery } from "convex/react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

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
	const [confirmedExpiry, setConfirmedExpiry] = useState<number>();
	const [checkedAt, setCheckedAt] = useState(Date.now);
	const [problem, setProblem] = useState<string>();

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
		destructiveLabel,
		undoDeadline,
	} = proposal;
	const undoExpiry = undoDeadline && (confirmedExpiry ?? undoDeadline);
	const hasCountdown = undoExpiry !== undefined && undoExpiry > checkedAt;
	const canUndo = isStraffepils || hasCountdown;

	async function sendResponse(send: typeof confirm) {
		setIsSaving(true);
		setProblem(undefined);
		try {
			await send({ proposalId });
			setConfirmedExpiry(send === confirm ? Date.now() + UNDO_WINDOW_MS : undefined);
			if (send === undo) toast.success("Gjenopprettet");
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
			{status === "open" && !isStraffepils && (
				<ConfirmForm
					confirmLabel={destructiveLabel ?? PROPOSAL_TEXTS.confirm}
					destructive={destructiveLabel !== undefined}
					disabled={isSaving}
					onConfirm={() => sendResponse(confirm)}
					onClose={() => sendResponse(cancel)}
				/>
			)}
			{status === "open" && isStraffepils && (
				<div className="flex items-center gap-5 py-3">
					<StraffepilsButton isDisabled={isSaving} onGive={() => sendResponse(confirm)} />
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
					icon={
						hasCountdown ? (
							<Countdown expiresAt={undoExpiry} onExpire={() => setCheckedAt(Date.now())} />
						) : undefined
					}
					action={
						<>
							{canUndo && (
								<Button
									variant="outline"
									size="sm"
									disabled={isSaving}
									onClick={() => sendResponse(undo)}
								>
									<UndoLabel>{PROPOSAL_TEXTS.undo}</UndoLabel>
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
