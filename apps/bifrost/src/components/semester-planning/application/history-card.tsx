import type { Doc } from "@workspace/backend/convex/dataModel";
import { isActiveStatus, STATUS_LABELS } from "@workspace/shared/semester/labels";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { Timeline, TimelineItem } from "@workspace/ui/components/products/timeline";
import { formatAuthorInitials } from "@/components/products/product-history-format";
import { formatShortDay, formatTimestamp } from "../format";
import type { ApplicationDetails, SemesterContext } from "./model";

type Activity = Doc<"companyApplicationActivity">;

export function getActorName(
	entry: Activity,
	application: ApplicationDetails["application"],
	memberNames: SemesterContext["memberNames"],
): string {
	if (entry.actor === "company") return application.contact.name;
	if (entry.actor === "system") return "Systemet";
	return (entry.actorUserId && memberNames.get(entry.actorUserId)) || "En editor";
}

function formatDaySuffix(date: string | undefined, prefix = ""): string {
	return date ? ` ${prefix}${formatShortDay(date)}` : "";
}

function describeActivity(
	entry: Activity,
	offers: ApplicationDetails["offers"],
	actorName: string,
): string {
	const offerDate = offers.find((offer) => offer._id === entry.offerId)?.date;
	const quoted = entry.comment ? `: «${entry.comment}»` : "";

	switch (entry.type) {
		case "submitted":
			return "Søknad mottatt fra Hugin";
		case "date_assigned":
			return `${actorName} valgte ${entry.date ? formatShortDay(entry.date) : "en dato"}`;
		case "date_cleared":
			return `${actorName} fjernet datoen${formatDaySuffix(entry.date)}`;
		case "event_linked":
			return `${actorName} opprettet arrangementet`;
		case "details_changed":
			return `${actorName} endret søknaden`;
		case "status_changed":
			break;
	}

	switch (entry.toStatus) {
		case "offer_sent":
			return `${actorName} opprettet tilbud${formatDaySuffix(offerDate, "for ")}`;
		case "new_date_requested":
			return `${actorName} ba om en annen dato via lenken${quoted}`;
		case "confirmed":
			return entry.actor === "company"
				? `${actorName} godtok tilbudet via lenken`
				: `${actorName} markerte søknaden som bekreftet${quoted}`;
		case "declined":
			return `${actorName} takket nei via lenken${quoted}`;
		case "rejected":
			return `${actorName} avslo søknaden${quoted}`;
		case "withdrawn":
			return entry.actor === "company"
				? `${actorName} takket nei via lenken${quoted}`
				: `${actorName} arkiverte søknaden${quoted}`;
		case "applied":
			return entry.fromStatus && !isActiveStatus(entry.fromStatus)
				? `${actorName} gjenåpnet søknaden`
				: `Søknaden gikk tilbake til «${STATUS_LABELS.applied}» fordi datoen ble endret`;
		default:
			return `${actorName} endret status`;
	}
}

export function HistoryCard({
	details,
	memberNames,
}: Readonly<{ details: ApplicationDetails; memberNames: SemesterContext["memberNames"] }>) {
	const entries = [...details.activity].sort((a, b) => b._creationTime - a._creationTime);

	return (
		<Panel title="Historikk">
			<PanelBody className="py-1">
				<Timeline>
					{entries.map((entry) => {
						const actor = getActorName(entry, details.application, memberNames);
						return (
							<TimelineItem
								key={entry._id}
								initials={formatAuthorInitials(actor)}
								meta={formatTimestamp(entry._creationTime, "dayTime")}
							>
								<span className="break-words">
									{describeActivity(entry, details.offers, actor)}
								</span>
							</TimelineItem>
						);
					})}
				</Timeline>
			</PanelBody>
		</Panel>
	);
}
