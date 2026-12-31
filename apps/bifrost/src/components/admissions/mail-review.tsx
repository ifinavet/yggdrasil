"use client";
import { api } from "@workspace/backend/convex/api";
import { ActionButton } from "@workspace/ui/components/action-button";
import { ConfirmDialog } from "@workspace/ui/components/confirm-dialog";
import { LoadingRegion, TextSkeleton } from "@workspace/ui/components/loading-skeletons";
import { OptionSelect } from "@workspace/ui/components/option-select";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useAction } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { Candidate } from "./model";

const preview = api.admissions.delivery.actions.preview;
type MailKind = FunctionArgs<typeof preview>["kind"];
type Mail = FunctionReturnType<typeof preview>;
export type Review = {
	candidates: Pick<Candidate, "_id" | "revision" | "name" | "decision" | "email">[];
	kind: Exclude<MailKind, "welcome" | "reminder">;
	room?: string;
	startAt?: number;
	title: string;
	description: string;
	label: string;
	submit: () => Promise<boolean>;
};
export function MailReview({
	review,
	onClose,
	error,
}: Readonly<{ review: Review; onClose: () => void; error?: string }>) {
	const loadPreview = useAction(preview);
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [kind, setKind] = useState<MailKind>(review.kind);
	const [mail, setMail] = useState<Mail>();
	const [hasFailed, setHasFailed] = useState(false);
	const [retryCount, setRetryCount] = useState(0);
	const [isTesting, setIsTesting] = useState(false);
	const candidate = review.candidates[selectedIndex];
	const applicationId = candidate?._id;
	const expectedRevision = candidate?.revision;
	const { room, startAt } = review;
	useEffect(() => {
		if (!applicationId || expectedRevision === undefined) return;
		let active = true;
		setMail(undefined);
		setHasFailed(false);
		void loadPreview({ applicationId, expectedRevision, kind, room, startAt }).then(
			(result) => {
				if (active) setMail(result);
			},
			() => {
				if (active) setHasFailed(true);
			},
		);
		return () => {
			active = false;
		};
	}, [loadPreview, applicationId, expectedRevision, kind, room, startAt, retryCount]);
	if (!candidate) return null;
	async function sendTest() {
		if (!applicationId || expectedRevision === undefined) return;
		setIsTesting(true);
		try {
			await loadPreview({ applicationId, expectedRevision, kind, room, startAt, test: true });
			toast.success("Test lagt i kø til din egen adresse");
		} catch {
			toast.error("Kunne ikke sende testmeldingen.");
		} finally {
			setIsTesting(false);
		}
	}
	const isWelcome = review.kind === "decision" && candidate.decision === "accepted";
	const isReminder = review.kind === "invite" || review.kind === "move" || review.kind === "room";
	return (
		<ConfirmDialog
			confirmHint={review.description}
			onClose={onClose}
			title={review.title}
			description={review.description}
			confirmLabel={review.label}
			error={error}
			disabled={!mail || mail.recipient !== candidate.email || isTesting || kind !== review.kind}
			onConfirm={review.submit}
		>
			<div className="grid max-h-[52dvh] min-w-0 gap-3 overflow-y-auto text-sm">
				{review.candidates.length > 1 && (
					<div className="grid gap-1">
						<label htmlFor="mail-recipient">Mottaker</label>
						<OptionSelect
							id="mail-recipient"
							value={selectedIndex}
							onChange={(index) => {
								setSelectedIndex(index);
								setKind(review.kind);
							}}
							options={review.candidates.map((_, index) => index)}
							optionLabel={(index) => {
								const row = review.candidates[index];
								if (review.kind !== "decision") return row?.name;
								return `${row?.name} (${row?.decision === "accepted" ? "tilbud" : "avslag"})`;
							}}
						/>
					</div>
				)}
				{(isWelcome || isReminder) && (
					<div className="grid gap-1">
						<label htmlFor="mail-kind">E-posttype</label>
						<OptionSelect
							id="mail-kind"
							value={kind}
							onChange={setKind}
							options={[
								review.kind,
								...(isWelcome ? ["welcome" as const] : []),
								...(isReminder ? ["reminder" as const] : []),
							]}
							optionLabel={(option) => {
								if (option === "welcome") return "Velkomstmelding ved opprettelse av konto";
								if (option === "reminder") return "Automatisk påminnelse";
								return isWelcome ? "Tilbud" : "Intervju";
							}}
						/>
					</div>
				)}
				{kind === "welcome" && (
					<p>
						Eksempel med skjult passord og inaktiv Slack-lenke. Velg Tilbud for å sende tilbudet.
					</p>
				)}
				{kind === "reminder" && (
					<p>Påminnelser sendes automatisk. Velg Intervju for å fortsette.</p>
				)}
				{hasFailed && (
					<div role="alert">
						Kunne ikke vise e-posten. Kontroller at søknaden fortsatt er uendret.{" "}
						<ActionButton
							hint="Hent en ny forhåndsvisning uten å sende e-post."
							type="button"
							variant="outline"
							onClick={() => setRetryCount(retryCount + 1)}
						>
							Prøv igjen
						</ActionButton>
					</div>
				)}
				{mail && (
					<>
						<div className="grid gap-1 break-words">
							<strong>{mail.subject}</strong>
							<span>Til {mail.recipient}</span>
						</div>
						<iframe
							title="Forhåndsvisning av e-post"
							sandbox=""
							referrerPolicy="no-referrer"
							srcDoc={mail.html}
							className="h-[30dvh] w-full rounded-md border bg-white"
						/>
						<ActionButton
							hint="Send bare denne e-posten til din egen adresse."
							variant="outline"
							type="button"
							disabled={isTesting}
							onClick={() => void sendTest()}
						>
							Send test til meg
						</ActionButton>
					</>
				)}
				{!mail && !hasFailed && (
					<LoadingRegion label="Henter e-post" className="grid gap-3">
						<TextSkeleton lines={2} />
						<Skeleton className="h-[30dvh]" />
					</LoadingRegion>
				)}
			</div>
		</ConfirmDialog>
	);
}
