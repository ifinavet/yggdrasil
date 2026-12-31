"use client";

import { api } from "@workspace/backend/convex/api";
import type { Id } from "@workspace/backend/convex/dataModel";
import { PROPOSAL_TEXTS, UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { listEmailFields } from "@workspace/shared/email";
import { getConvexErrorMessage } from "@workspace/shared/utils";
import { Button } from "@workspace/ui/components/button";
import { ChangeCard } from "@workspace/ui/components/change-card";
import { ConfirmForm } from "@workspace/ui/components/confirm-form";
import { CardSkeleton, LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Note } from "@workspace/ui/components/note";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { UndoLabel } from "@workspace/ui/components/undo-label";
import { Countdown } from "@workspace/ui/components/undo-toast";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import dynamic from "next/dynamic";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

const StraffepilsButton = dynamic(
	() => import("./straffepils-button").then((module) => module.StraffepilsButton),
	{ ssr: false, loading: () => <div className="h-12.5 max-w-84 flex-1" /> },
);

export type ProposalId = Id<"assistantProposals">;
type Email = NonNullable<
	NonNullable<FunctionReturnType<typeof api.assistant.proposals.get>>["email"]
>;

const listEmailParts = (email: Email, senderSelect?: ReactNode) => [
	{ label: "Fra", to: senderSelect ?? email.from },
	...listEmailFields(email).slice(1),
	{ label: "Tekst", to: email.text },
];

function SenderSelect({
	email,
	isDisabled,
	onChoose,
}: Readonly<{ email: Email; isDisabled: boolean; onChoose: (address: string) => void }>) {
	const nameBySender = new Map(email.senders.map(({ address, from }) => [address, from]));
	return (
		<OptionSelect
			aria-label="Fra"
			value={email.replyTo[0]}
			options={[...nameBySender.keys()]}
			optionLabel={(address) => nameBySender.get(address) ?? address}
			optionClassName="whitespace-normal wrap-anywhere text-left"
			className="data-[size=default]:h-auto *:data-[slot=select-value]:line-clamp-none"
			disabled={isDisabled}
			onChange={onChoose}
		/>
	);
}

function DeliveryNote({ delivery }: Readonly<{ delivery: Email["delivery"] }>) {
	return (
		<Note tone={delivery?.hasFailed ? "bad" : "ok"} role="status">
			{delivery?.label}
		</Note>
	);
}

export function ProposalCard({ proposalId }: Readonly<{ proposalId: ProposalId }>) {
	const proposal = useQuery(api.assistant.proposals.get, { proposalId });
	const confirm = useMutation(api.assistant.proposals.confirm);
	const cancel = useMutation(api.assistant.proposals.cancel);
	const undo = useMutation(api.assistant.proposals.undo);
	const chooseSender = useMutation(api.mail.drafts.chooseSender);
	const [isSaving, setIsSaving] = useState(false);
	const [confirmedExpiry, setConfirmedExpiry] = useState<number>();
	const [checkedAt, setCheckedAt] = useState(Date.now);
	const [errorMessage, setErrorMessage] = useState<string>();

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
		email,
	} = proposal;
	const undoExpiry = undoDeadline && (confirmedExpiry ?? undoDeadline);
	const hasCountdown = undoExpiry !== undefined && undoExpiry > checkedAt;
	const canUndo = isStraffepils || hasCountdown;

	async function sendResponse(respond: () => Promise<unknown>) {
		setIsSaving(true);
		setErrorMessage(undefined);
		try {
			await respond();
		} catch (error) {
			setErrorMessage(getConvexErrorMessage(error, "Noe gikk galt. Prøv igjen."));
		} finally {
			setIsSaving(false);
		}
	}

	const confirmProposal = () =>
		sendResponse(async () => {
			await confirm({ proposalId, cardVersion: email?.version });
			setConfirmedExpiry(Date.now() + UNDO_WINDOW_MS);
		});
	const cancelProposal = () => sendResponse(() => cancel({ proposalId }));
	const undoProposal = () =>
		sendResponse(async () => {
			await undo({ proposalId });
			setConfirmedExpiry(undefined);
			toast.success("Gjenopprettet");
		});

	const senderSelect = status === "open" && email && email.senders.length > 1 && (
		<SenderSelect
			email={email}
			isDisabled={isSaving}
			onChoose={(address) => sendResponse(() => chooseSender({ draftId: email.draftId, address }))}
		/>
	);

	return (
		<ChangeCard
			title={title}
			changes={email ? listEmailParts(email, senderSelect || undefined) : changes}
			isExpanded={email !== undefined}
		>
			{status === "open" && isOutdated && (
				<Note tone="warn" role="status">
					{PROPOSAL_TEXTS.outdated}
				</Note>
			)}
			{errorMessage && (
				<Note tone="bad" role="alert">
					{errorMessage}
				</Note>
			)}
			{status === "open" && !isStraffepils && (
				<ConfirmForm
					confirmLabel={
						destructiveLabel ?? (email ? PROPOSAL_TEXTS.sendEmail : PROPOSAL_TEXTS.confirm)
					}
					isDestructive={destructiveLabel !== undefined}
					disabled={isSaving}
					onConfirm={confirmProposal}
					onClose={cancelProposal}
				/>
			)}
			{status === "open" && isStraffepils && (
				<div className="flex items-center gap-5 py-3">
					<StraffepilsButton isDisabled={isSaving} onGive={confirmProposal} />
					<Button variant="outline" size="sm" disabled={isSaving} onClick={cancelProposal}>
						{PROPOSAL_TEXTS.cancel}
					</Button>
				</div>
			)}
			{status === "done" && email && <DeliveryNote delivery={email.delivery} />}
			{status === "done" && !email && (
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
								<Button variant="outline" size="sm" disabled={isSaving} onClick={undoProposal}>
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
