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
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@workspace/ui/components/dialog";
import { Callout } from "@workspace/ui/components/products/callout";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { shortDayTitle } from "../format";
import { StatusBadge } from "../status-badge";

type FinalizeResult = FunctionReturnType<
	typeof api.semesterPlanning.semesters.mutations.finalizePlan
>;

function eventCountText(count: number): string {
	return count === 1 ? "1 arrangement" : `${count} arrangementer`;
}

function unpublishedEventCountText(count: number): string {
	return count === 1 ? "1 upublisert arrangement" : `${count} upubliserte arrangementer`;
}

function applicationCountText(count: number): string {
	return count === 1 ? "1 søknad er ikke avklart" : `${count} søknader er ikke avklart`;
}

function WaitingApplicationsButton({
	applications,
}: Readonly<{ applications: readonly Doc<"companyApplications">[] }>) {
	return (
		<Dialog>
			<DialogTrigger asChild>
				<Button variant="outline">{applications.length} venter på svar</Button>
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>{applicationCountText(applications.length)}</DialogTitle>
					<DialogDescription>
						Planen ferdigstilles når alle søknadene under har fått dato og svart på tilbudet.
					</DialogDescription>
				</DialogHeader>
				<ul className="max-h-60 divide-y overflow-y-auto rounded-md border text-sm">
					{applications.map((application) => (
						<li key={application._id} className="flex items-center justify-between gap-3 px-3 py-2">
							<Link
								href={`/semesterplan/soknad/${application._id}`}
								className="truncate font-medium underline-offset-2 hover:underline"
							>
								{application.registry.name}
							</Link>
							<span className="flex shrink-0 items-center gap-4">
								<StatusBadge status={application.status} />
								<span className="w-20 text-right text-muted-foreground tabular-nums">
									{application.assignedDate
										? shortDayTitle(application.assignedDate)
										: "Ingen dato"}
								</span>
							</span>
						</li>
					))}
				</ul>
				<DialogFooter>
					<DialogClose asChild>
						<Button variant="outline">Lukk</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/**
 * «Lag arrangementer»: after a confirmation listing each company and date, makes an unpublished
 * event for every confirmed application without one, and marks the plan as finished once none
 * wait. While applications wait for a date, an offer or an answer it also lists them, each linking
 * to its page. Afterwards it says how many events were made, and which companies need a profile
 * first.
 */
export function FinalizePlanButton({
	semester,
	waiting,
	needingEvent,
}: Readonly<{
	semester: Doc<"semesters">;
	waiting: readonly Doc<"companyApplications">[];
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

	const count = needingEvent.length;
	const stillWaiting = waiting.length > 0;
	const planConsequence = stillWaiting
		? "Planen ferdigstilles først når søknadene som venter er avklart."
		: "Planen kan gjenåpnes, men arrangementene og fakturaene blir liggende.";
	return (
		<>
			{stillWaiting && <WaitingApplicationsButton applications={waiting} />}
			<AlertDialog open={open} onOpenChange={setOpen}>
				{/* Kept mounted once finished, so the result below stays open. */}
				{(count > 0 || (!finalized && !stillWaiting)) && (
					<AlertDialogTrigger asChild>
						<Button>
							Lag arrangementer
							{count > 0 && ` (${count})`}
						</Button>
					</AlertDialogTrigger>
				)}
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							{count > 0
								? `Lage ${unpublishedEventCountText(count)}?`
								: `Lage arrangementer for ${semesterName(semester.term, semester.year, { inSentence: true })}?`}
						</AlertDialogTitle>
						<AlertDialogDescription>
							{count > 0
								? `Hver bedrift under får et upublisert arrangement på datoen sin. Mangler den kontaktperson eller medhjelpere fra Navet, foreslås de. En bedrift uten profil i Bifrost hoppes over, og du får se hvilke etterpå. Fakturaene legges klar til å sendes etter arrangementet. Ingenting publiseres eller sendes nå. ${planConsequence}`
								: "Alle bekreftede søknader har allerede et arrangement. Planen markeres som ferdigstilt, og den kan gjenåpnes senere."}
						</AlertDialogDescription>
					</AlertDialogHeader>
					{count > 0 && (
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
							{count > 0 ? `Lag ${eventCountText(count)}` : "Ferdigstill plan"}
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
					<DialogTitle>
						{result && result.waiting > 0 ? "Planen er fortsatt åpen" : "Planen er ferdigstilt"}
					</DialogTitle>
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

/** «Gjenåpne planen»: marks the plan as not finished, so it can be changed and finished again. */
export function UnfinalizePlanButton({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const unfinalizePlan = useMutation(api.semesterPlanning.semesters.mutations.unfinalizePlan);
	const [saving, setSaving] = useState(false);

	const unfinalize = async () => {
		setSaving(true);
		try {
			await unfinalizePlan({ semesterId: semester._id });
			toast.success("Planen er gjenåpnet.");
		} catch (error) {
			toast.error(convexErrorMessage(error, "Kunne ikke gjenåpne planen. Prøv igjen."));
		} finally {
			setSaving(false);
		}
	};

	return (
		<Button size="sm" variant="outline" disabled={saving} onClick={unfinalize}>
			Gjenåpne planen
		</Button>
	);
}
