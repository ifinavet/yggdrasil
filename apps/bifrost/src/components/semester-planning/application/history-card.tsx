import type { Doc } from "@workspace/backend/convex/dataModel";
import { isActiveStatus, STATUS_LABELS } from "@workspace/shared/semester/labels";
import { Panel, PanelBody } from "@workspace/ui/components/panel";
import { Timeline, TimelineItem } from "@workspace/ui/components/products/timeline";
import { formatAuthorInitials } from "@/components/products/product-history-format";
import { formatMoment, formatShortDay } from "../format";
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

function describe(entry: Activity, offers: ApplicationDetails["offers"], who: string): string {
	const offerDate = offers.find((offer) => offer._id === entry.offerId)?.date;
	const quoted = entry.comment ? `: «${entry.comment}»` : "";

	switch (entry.type) {
		case "submitted":
			return "Søknad mottatt fra Hugin";
		case "date_assigned":
			return `${who} valgte ${entry.date ? formatShortDay(entry.date) : "en dato"}`;
		case "date_cleared":
			return `${who} fjernet datoen${formatDaySuffix(entry.date)}`;
		case "event_linked":
			return `${who} opprettet arrangementet`;
		case "details_changed":
			return `${who} endret søknaden`;
		case "status_changed":
			break;
	}

	switch (entry.toStatus) {
		case "offer_sent":
			return `${who} opprettet tilbud${formatDaySuffix(offerDate, "for ")}`;
		case "new_date_requested":
			return `${who} ba om en annen dato via lenken${quoted}`;
		case "confirmed":
			return entry.actor === "company"
				? `${who} godtok tilbudet via lenken`
				: `${who} markerte søknaden som bekreftet${quoted}`;
		case "declined":
			return `${who} takket nei via lenken${quoted}`;
		case "rejected":
			return `${who} avslo søknaden${quoted}`;
		case "withdrawn":
			return entry.actor === "company"
				? `${who} takket nei via lenken${quoted}`
				: `${who} arkiverte søknaden${quoted}`;
		case "applied":
			return entry.fromStatus && !isActiveStatus(entry.fromStatus)
				? `${who} gjenåpnet søknaden`
				: `Søknaden gikk tilbake til «${STATUS_LABELS.applied}» fordi datoen ble endret`;
		default:
			return `${who} endret status`;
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
								meta={formatMoment(entry._creationTime, "dayTime")}
							>
								<span className="break-words">{describe(entry, details.offers, actor)}</span>
							</TimelineItem>
						);
					})}
				</Timeline>
			</PanelBody>
		</Panel>
	);
}
