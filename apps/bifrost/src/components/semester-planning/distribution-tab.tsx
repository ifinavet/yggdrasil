"use client";

import { api } from "@workspace/backend/convex/api";
import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { LoadingRegion } from "@workspace/ui/components/loading-skeletons";
import { Panel } from "@workspace/ui/components/panel";
import { Skeleton } from "@workspace/ui/components/skeleton";
import { useQuery } from "convex/react";
import { Hand } from "lucide-react";
import { useMemo } from "react";
import { getRequestedDates } from "./application/model";
import { DistributionBanners } from "./distribution/distribution-banners";
import { DistributionEmpty } from "./distribution/distribution-empty";
import { DistributionMatrix } from "./distribution/distribution-matrix";
import { FinalizePlanButton } from "./distribution/finalize-plan-button";
import { SendOffersButton } from "./distribution/send-offers-button";
import { sortForMatrix, summarizeDistribution } from "./distribution/summary";
import { SemesterActions } from "./semester-actions";

export function DistributionTab({ semester }: Readonly<{ semester: Doc<"semesters"> }>) {
	const details = useQuery(api.semesterPlanning.semesters.queries.get, {
		semesterId: semester._id,
	});
	const applications = useQuery(api.semesterPlanning.applications.queries.listForSemester, {
		semesterId: semester._id,
	});
	const requestedDates = useMemo(
		() =>
			new Map<Id<"companyApplications">, string[]>(
				(applications ?? []).map((application) => [
					application._id,
					getRequestedDates(application, application.latestOffer),
				]),
			),
		[applications],
	);
	const summary = useMemo(() => summarizeDistribution(applications ?? []), [applications]);
	const sorted = useMemo(() => sortForMatrix(applications ?? []), [applications]);

	if (!details || !applications) {
		return (
			<LoadingRegion label="Laster fordelingen" className="grid gap-4">
				<Skeleton className="h-6 w-2/3" />
				<Skeleton className="h-96 w-full rounded-lg" />
			</LoadingRegion>
		);
	}

	if (applications.length === 0) {
		return <DistributionEmpty semester={details.semester} dates={details.dates} />;
	}

	const isClosed = details.semester.status === "closed";

	return (
		<div className="grid min-w-0 gap-4">
			<SemesterActions>
				{!isClosed && <SendOffersButton applications={summary.readyForOffer} />}
				<FinalizePlanButton
					semester={details.semester}
					waiting={summary.waiting}
					eventlessApplications={summary.eventlessApplications}
				/>
			</SemesterActions>

			<DistributionBanners
				semester={details.semester}
				finalizedByName={details.finalizedByName}
				newDateRequests={summary.newDateRequests}
				requestedDates={requestedDates}
			/>

			<section aria-label="Fordeling av datoer" className="min-w-0">
				<Panel className="pt-4 pb-1">
					{!isClosed && (
						<p className="flex items-center gap-2 px-4 pb-3.5 text-caption text-muted-foreground">
							<Hand className="size-3.5 shrink-0" aria-hidden />
							Klikk en dato for å velge den for bedriften. Med mus kan du også dra den valgte datoen
							til en annen.
						</p>
					)}
					{details.dates.length > 0 ? (
						<DistributionMatrix
							applications={sorted}
							dates={details.dates}
							holders={summary.holders}
							requestedDates={requestedDates}
							isSemesterClosed={isClosed}
						/>
					) : (
						<p className="border-t px-4 py-10 text-center text-sm text-muted-foreground">
							Semesteret har ingen datoer ennå.
						</p>
					)}
				</Panel>
			</section>
		</div>
	);
}
