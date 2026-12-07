"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { semesterName } from "@workspace/shared/semester/labels";
import { convexErrorMessage } from "@workspace/shared/utils";
import {
	AlertDialog,
	AlertDialogCancel,
	AlertDialogContent,
	AlertDialogDescription,
	AlertDialogFooter,
	AlertDialogHeader,
	AlertDialogTitle,
	AlertDialogTrigger,
} from "@workspace/ui/components/alert-dialog";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { Callout } from "@workspace/ui/components/products/callout";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { shortDayTitle } from "../format";

type FinalizeResult = FunctionReturnType<
	typeof api.semesterPlanning.semesters.mutations.finalizePlan
>;

function eventCountText(count: number): string {
	return count === 1 ? "1 arrangement" : `${count} arrangementer`;
}

function unpublishedEventCountText(count: number): string {
	return count === 1 ? "1 upublisert arrangement" : `${count} upubliserte arrangementer`;
}

/**
 * «Lag arrangementer»: after a confirmation listing each company and date, makes an unpublished
 * event for every confirmed application and marks the plan as finished. While applications wait
 * for an offer or an answer the button is quieter and says how many; the backend then refuses.
 * Afterwards it says how many events were made, and which companies need a profile first.
 */
export function FinalizePlanButton({
	semester,
	waiting,
	needingEvent,
}: Readonly<{
	semester: Doc<"semesters">;
	waiting: number;
	needingEvent: readonly Doc<"companyApplications">[];
}>) {
	const finalized = semester.planFinalizedAt !== undefined;
	const finalizePlan = useMutation(api.semesterPlanning.semesters.mutations.finalizePlan);
	const [open, setOpen] = useState(false);
	const [saving, setSaving] = useState(false);
	const [result, setResult] = useState<FinalizeResult | null>(null);

	const finalize = async () => {
		setSaving(true);
		try {
			setResult(await finalizePlan({ semesterId: semester._id }));
			setOpen(false);
		} catch (error) {
			toast.error(convexErrorMessage(error, "Kunne ikke ferdigstille planen. Prøv igjen."));
		} finally {
			setSaving(false);
		}
	};

	const waitingText = waiting === 1 ? "1 søknad venter" : `${waiting} søknader venter`;
	const count = needingEvent.length;
	const ready = waiting === 0;
	return (
		<>
			<AlertDialog open={open} onOpenChange={setOpen}>
				{/* Kept mounted once finished, so the result below stays open. */}
				{!finalized && (
					<AlertDialogTrigger asChild>
						<Button variant={ready ? "default" : "outline"}>
							Lag arrangementer
							{ready ? count > 0 && ` (${count})` : ` (${waiting} venter)`}
						</Button>
					</AlertDialogTrigger>
				)}
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{ready && count > 0
								? `Lage ${unpublishedEventCountText(count)}?`
								: `Lage arrangementer for ${semesterName(semester.term, semester.year, { inSentence: true })}?`}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{!ready &&
								`${waitingText} fortsatt på tilbud eller svar. Planen kan ferdigstilles når alle er avklart.`}
							{ready &&
								count > 0 &&
								"Hver bedrift under får et upublisert arrangement på datoen sin. Mangler den kontaktperson eller medhjelpere fra Navet, foreslås de. En bedrift uten profil i Bifrost hoppes over, og du får se hvilke etterpå. Fakturaene legges klar til å sendes etter arrangementet. Ingenting publiseres eller sendes nå. Planen kan gjenåpnes, men arrangementene og fakturaene blir liggende."}
							{ready &&
								count === 0 &&
								"Alle bekreftede søknader har allerede et arrangement. Planen markeres som ferdigstilt, og den kan gjenåpnes senere."}
						</AlertDialogDescription>
					</AlertDialogHeader>
					{ready && count > 0 && (
						<ul className="max-h-60 divide-y overflow-y-auto rounded-md border text-sm">
							{needingEvent.map((application) => (
								<li key={application._id} className="flex justify-between gap-3 px-3 py-2">
									<span className="truncate font-medium">{application.registry.name}</span>
									<span className="shrink-0 text-muted-foreground tabular-nums">
										{application.assignedDate && shortDayTitle(application.assignedDate)}
									</span>
								</li>
							))}
						</ul>
					)}
					<AlertDialogFooter>
						<AlertDialogCancel disabled={saving}>Avbryt</AlertDialogCancel>
						<Button disabled={saving} onClick={finalize}>
							{ready && count > 0 ? `Lag ${eventCountText(count)}` : "Ferdigstill plan"}
						</Button>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			<FinalizeResultDialog result={result} onClose={() => setResult(null)} />
		</>
	);
}

function createdText(created: number): string {
	if (created === 0) return "Ingen nye arrangementer trengtes.";
	if (created === 1) return "1 upublisert arrangement er laget.";
	return `${created} upubliserte arrangementer er laget.`;
}

/** How many draft events the plan made, and the companies that need a profile in Bifrost first. */
function FinalizeResultDialog({
	result,
	onClose,
}: Readonly<{ result: FinalizeResult | null; onClose: () => void }>) {
	const created = result?.created ?? 0;
	const missing = result?.missingProfile ?? [];

	return (
		<Dialog open={result !== null} onOpenChange={(next) => !next && onClose()}>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>Planen er ferdigstilt</DialogTitle>
					<DialogDescription>
						{createdText(created)} Du finner dem under{" "}
						<Link href="/events" className="underline underline-offset-3">
							Arrangementer
						</Link>
						.
					</DialogDescription>
				</DialogHeader>

				{missing.length > 0 && (
					<Callout tone="warning">
						<p className="font-medium">
							{missing.length === 1
								? "Denne bedriften har ingen profil i Bifrost, så arrangementet er ikke laget:"
								: "Disse bedriftene har ingen profil i Bifrost, så arrangementene er ikke laget:"}
						</p>
						<ul className="mt-1.5 list-disc pl-5">
							{missing.map((name) => (
								<li key={name}>{name}</li>
							))}
						</ul>
						<p className="mt-1.5">Opprett profilen, og så arrangementet fra søknaden.</p>
					</Callout>
				)}

				<DialogFooter>
					{missing.length > 0 && (
						<Button asChild variant="outline">
							<Link href="/companies/create-company">
								<Plus aria-hidden /> Opprett bedrift
							</Link>
						</Button>
					)}
					<Button onClick={onClose}>Lukk</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** «Angre ferdigstilling»: marks the plan as not finished, so it can be changed and finished again. */
export function UnfinalizePlanButton({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const unfinalizePlan = useMutation(api.semesterPlanning.semesters.mutations.unfinalizePlan);
	const [saving, setSaving] = useState(false);

	const unfinalize = async () => {
		setSaving(true);
		try {
			await unfinalizePlan({ semesterId: semester._id });
			toast.success("Planen er ikke lenger ferdigstilt.");
		} catch (error) {
			toast.error(convexErrorMessage(error, "Kunne ikke angre ferdigstillingen. Prøv igjen."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Button size="sm" variant="outline" disabled={saving} onClick={unfinalize}>
			Angre ferdigstilling
		</Button>
	);
}
