"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage } from "@workspace/shared/utils";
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
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@workspace/ui/components/dialog";
import { useMutation } from "convex/react";
import { Link2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { formatShortDayTitle } from "../format";
import { buildOfferEmail, buildOfferUrl, OfferLink } from "../offer-link";
import { ApplicationDates } from "./application-dates";

type MadeOffer = {
	application: Doc<"companyApplications">;
	date: string;
	url: string;
};

export function SendOffersButton({
	applications,
}: Readonly<{ applications: readonly Doc<"companyApplications">[] }>) {
	const sendOffer = useMutation(api.semesterPlanning.offers.mutations.sendOffer);
	const [confirming, setConfirming] = useState(false);
	const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
	const [made, setMade] = useState<MadeOffer[]>([]);

	const createAllOffers = async () => {
		const batch = applications.flatMap((application) =>
			application.assignedDate ? [{ application, date: application.assignedDate }] : [],
		);
		const total = batch.length;
		setConfirming(false);
		setProgress({ done: 0, total });

		const results: MadeOffer[] = [];
		for (const [index, { application, date }] of batch.entries()) {
			try {
				const { linkToken } = await sendOffer({ applicationId: application._id });
				results.push({ application, date, url: buildOfferUrl(linkToken) });
			} catch (error) {
				toast.error(
					`${application.registry.name}: ${getConvexErrorMessage(error, "Kunne ikke lage tilbudet.")}`,
				);
			}
			setProgress({ done: index + 1, total });
		}

		setProgress(null);
		setMade(results);
	};

	const count = applications.length;
	if (count === 0 && made.length === 0 && progress === null) return null;
	return (
		<>
			<AlertDialog open={confirming} onOpenChange={setConfirming}>
				<AlertDialogTrigger asChild>
					<Button variant="outline" disabled={count === 0 || progress !== null}>
						<Link2 aria-hidden />
						{progress
							? `Lager ${progress.done} av ${progress.total}`
							: `Lag tilbud til ${count} med dato`}
					</Button>
				</AlertDialogTrigger>
				<AlertDialogContent>
					<AlertDialogHeader>
						<AlertDialogTitle>
							Lage tilbud til {count} {count === 1 ? "bedrift" : "bedrifter"}?
						</AlertDialogTitle>
						<AlertDialogDescription>
							Hver bedrift får en lenke der de godtar datoen, ber om en annen eller takker nei. Du
							sender lenkene selv på e-post. Et tidligere tilbud slutter å virke.
						</AlertDialogDescription>
					</AlertDialogHeader>
					<ApplicationDates applications={applications} />
					<AlertDialogFooter>
						<AlertDialogCancel>Avbryt</AlertDialogCancel>
						<Button onClick={() => void createAllOffers()}>
							<Link2 aria-hidden />
							Lag {count} tilbud
						</Button>
					</AlertDialogFooter>
				</AlertDialogContent>
			</AlertDialog>

			<Dialog open={made.length > 0} onOpenChange={(open) => !open && setMade([])}>
				<DialogContent className="sm:max-w-xl">
					<DialogHeader>
						<DialogTitle>
							{made.length} {made.length === 1 ? "tilbud er klart" : "tilbud er klare"}
						</DialogTitle>
						<DialogDescription>
							Bifrost sender ikke tilbudene. Send lenkene til bedriftene fra e-posten din. Du finner
							dem også på hver søknad.
						</DialogDescription>
					</DialogHeader>
					<Box as="ul" tone="plain" divided className="max-h-[60vh] overflow-y-auto">
						{made.map(({ application, date, url }) => (
							<li key={application._id} className="grid gap-2 px-3 py-3 text-sm">
								<div className="flex justify-between gap-3">
									<span className="truncate font-medium">{application.registry.name}</span>
									<span className="shrink-0 text-muted-foreground tabular-nums">
										{formatShortDayTitle(date)}
									</span>
								</div>
								<span className="truncate text-xs text-muted-foreground">
									{application.contact.name} · {application.contact.email}
								</span>
								<OfferLink
									url={url}
									email={buildOfferEmail({
										to: application.contact.email,
										contactName: application.contact.name,
										date,
										url,
									})}
								/>
							</li>
						))}
					</Box>
					<DialogFooter>
						<Button variant="outline" onClick={() => setMade([])}>
							Lukk
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}
