"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc } from "@workspace/backend/convex/dataModel";
import { getConvexErrorMessage, pluralize } from "@workspace/shared/utils";
import { Box } from "@workspace/ui/components/box";
import { Button } from "@workspace/ui/components/button";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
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

type CreatedOffer = {
	application: Doc<"companyApplications">;
	date: string;
	url: string;
};

export function SendOffersButton({
	applications,
}: Readonly<{ applications: readonly Doc<"companyApplications">[] }>) {
	const sendOffer = useMutation(api.semesterPlanning.offers.mutations.sendOffer);
	const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
	const [createdOffers, setCreatedOffers] = useState<CreatedOffer[]>([]);

	const createAllOffers = async () => {
		const assignedApplications = applications.flatMap((application) =>
			application.assignedDate ? [{ application, date: application.assignedDate }] : [],
		);
		const total = assignedApplications.length;
		setProgress({ done: 0, total });

		const results: CreatedOffer[] = [];
		for (const [index, { application, date }] of assignedApplications.entries()) {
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
		setCreatedOffers(results);
	};

	const count = applications.length;
	if (count === 0 && createdOffers.length === 0 && progress === null) return null;
	return (
		<>
			<ConfirmButton
				trigger={
					<Button variant="outline" disabled={count === 0 || progress !== null}>
						<Link2 aria-hidden />
						{progress
							? `Lager ${progress.done} av ${progress.total}`
							: `Lag tilbud til ${count} med dato`}
					</Button>
				}
				title={`Lage tilbud til ${pluralize(count, "bedrift", "bedrifter")}?`}
				description="Hver bedrift får en lenke der de godtar datoen, ber om en annen eller takker nei. Du sender lenkene selv på e-post. Et tidligere tilbud slutter å virke."
				confirmLabel={`Lag ${count} tilbud`}
				onConfirm={() => void createAllOffers()}
			>
				<ApplicationDates applications={applications} />
			</ConfirmButton>

			<Dialog
				open={createdOffers.length > 0}
				onOpenChange={(open) => !open && setCreatedOffers([])}
			>
				<DialogContent className="sm:max-w-xl">
					<DialogHeader>
						<DialogTitle>
							{pluralize(createdOffers.length, "tilbud er klart", "tilbud er klare")}
						</DialogTitle>
						<DialogDescription>
							Bifrost sender ikke tilbudene. Send lenkene til bedriftene fra e-posten din. Du finner
							dem også på hver søknad.
						</DialogDescription>
					</DialogHeader>
					<Box as="ul" tone="plain" isDivided className="max-h-[60vh] overflow-y-auto">
						{createdOffers.map(({ application, date, url }) => (
							<li key={application._id} className="grid gap-2 px-3 py-3 text-sm">
								<div className="flex justify-between gap-3">
									<span className="truncate font-medium">{application.registry.name}</span>
									<span className="shrink-0 text-muted-foreground tabular-nums">
										{formatShortDayTitle(date)}
									</span>
								</div>
								<span className="truncate text-xs text-muted-foreground">
									{application.contact.name}, {application.contact.email}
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
						<Button variant="outline" onClick={() => setCreatedOffers([])}>
							Lukk
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</>
	);
}
