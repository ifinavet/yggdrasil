import { buildInvoicePath } from "@workspace/shared/constants/urls";
import { STATUS_LABELS } from "@workspace/shared/semester/labels";
import { pluralize } from "@workspace/shared/utils";
import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, hasUserRole, internalRoles, requireRole } from "../auth/accessRights";
import { isArchivedEvent, isArchivedListing } from "../events/archive/helper";
import { findLatestCampaign } from "../feedback/delivery/campaigns";
import { findCampaignReport } from "../feedback/reports/helpers";
import { type QueryCtx, query } from "../functions";
import { resolveInvoice } from "../invoicing/details";
import { findInvoice } from "../invoicing/schedule";
import type { InvoiceSource } from "../invoicing/schema";

const LIMIT = 50;
const changeFieldLabels = {
	displayName: "Navn",
	description: "beskrivelse",
	logo: "logo",
} as const;
export const activityLabels: Record<Doc<"companyApplicationActivity">["type"], string> = {
	submitted: "Søknad sendt",
	status_changed: "Søknadsstatus endret",
	date_assigned: "Dato tildelt",
	date_cleared: "Tildelt dato fjernet",
	event_linked: "Arrangement knyttet til søknaden",
	details_changed: "Søknaden endret",
};
const orderStatusLabels = {
	awaiting_email: "Venter på e-postbekreftelse",
	confirmed: "Bekreftet",
	published: "Publisert",
	rejected: "Avslått",
};
const invoiceStatusLabels: Record<Doc<"invoices">["status"], string> = {
	pending: "Til fakturering",
	sent: "Sendt",
	cancelled: "Avbrutt",
};
const requestStatusLabels = {
	pending: "Endring av bedriftsprofil sendt inn",
	approved: "Endring av bedriftsprofil godkjent",
	rejected: "Endring av bedriftsprofil avslått",
};

type TimelineItem = {
	id: string;
	at: number;
	label: string;
	detail?: string;
	href?: string;
	dateLabel?: string;
};

function formatApplicationName(semester: Doc<"semesters"> | null) {
	if (!semester) return "Søknad";
	const term = semester.term === "spring" ? "vår" : "høst";
	return `Søknad, ${term} ${semester.year}`;
}

export function formatActivityDetail(activity: Doc<"companyApplicationActivity">) {
	if (activity.type !== "status_changed" || !activity.toStatus) return activity.date;
	const previous = activity.fromStatus ? `${STATUS_LABELS[activity.fromStatus]} → ` : "";
	return `${previous}${STATUS_LABELS[activity.toStatus]}`;
}

async function loadApplicationHistory(
	ctx: QueryCtx,
	applications: Doc<"companyApplications">[],
): Promise<TimelineItem[]> {
	const histories = await Promise.all(
		applications.map(async (application) => {
			const semester = await ctx.db.get(application.semesterId);
			const name = formatApplicationName(semester);
			const activities = await ctx.db
				.query("companyApplicationActivity")
				.withIndex("by_applicationId", (q) => q.eq("applicationId", application._id))
				.order("desc")
				.take(LIMIT);
			return activities.map((activity) => ({
				id: `application-${activity._id}`,
				at: activity._creationTime,
				label: `${name}: ${activityLabels[activity.type]}`,
				detail: formatActivityDetail(activity),
				href: `/semesterplan/soknad/${application._id}`,
				dateLabel: "Loggført",
			}));
		}),
	);
	return histories.flat();
}

function formatEventDetail(event: Doc<"events">) {
	if (isArchivedEvent(event)) return "Fra Navets arkiv";
	return event.published ? "Publisert" : "Utkast";
}

async function loadEventHistory(ctx: QueryCtx, events: Doc<"events">[]): Promise<TimelineItem[]> {
	const histories = await Promise.all(
		events.map(async (event) => {
			const entries: TimelineItem[] = [
				{
					id: `event-${event._id}`,
					at: event.eventStart,
					label: `Arrangement: ${event.title}`,
					detail: formatEventDetail(event),
					href: `/events/${event._id}`,
					dateLabel: "Arrangementsdato",
				},
			];
			const [campaign] = await ctx.db
				.query("feedbackCampaigns")
				.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
				.order("desc")
				.take(1);
			if (!campaign) return entries;

			const report = await findCampaignReport(ctx, campaign._id);
			if (report?.status !== "approved" || !report.approvedAt) return entries;
			entries.push({
				id: `report-${report._id}`,
				at: report.approvedAt,
				label: `${campaign.importKey ? "Tilbakemeldinger" : "Tilbakemeldingsrapport godkjent"}: ${event.title}`,
				href: `/events/${event._id}/report`,
				dateLabel: campaign.importKey ? "Siste svar" : "Godkjent",
			});
			return entries;
		}),
	);
	return histories.flat();
}

function getOrderDateLabel(order: Doc<"jobListingOrders">) {
	if (order.decidedAt) return "Avgjort";
	if (order.confirmedAt) return "Bekreftet";
	return "Registrert";
}

function buildOrderHistory(orders: Doc<"jobListingOrders">[]): TimelineItem[] {
	return orders.map((order) => ({
		id: `order-${order._id}`,
		at: order.decidedAt ?? order.confirmedAt ?? order._creationTime,
		label: `Annonsekjøp ${order.reference}: ${order.productName}`,
		detail: `${orderStatusLabels[order.status]} · ${pluralize(order.quantity, "annonse", "annonser")}`,
		dateLabel: getOrderDateLabel(order),
	}));
}

function describeListing(listing: Doc<"jobListings">) {
	if (isArchivedListing(listing)) return "Fra Navets arkiv";
	return listing.published ? "Publisert" : "Ikke publisert";
}

function getListingDateLabel(listing: Doc<"jobListings">) {
	if (isArchivedListing(listing)) return "Sendt inn";
	return listing.publishedAt === undefined ? "Opprettet" : "Publisert";
}

async function loadListings(ctx: QueryCtx, companyId: Id<"companies">) {
	const queryListings = () =>
		ctx.db
			.query("jobListings")
			.withIndex("by_company", (q) => q.eq("company", companyId))
			.order("desc");
	const listings = await Promise.all([
		queryListings()
			.filter((q) => q.eq(q.field("importKey"), undefined))
			.take(LIMIT),
		queryListings()
			.filter((q) => q.neq(q.field("importKey"), undefined))
			.take(LIMIT),
	]);
	return listings.flat();
}

async function loadListingHistory(
	ctx: QueryCtx,
	listings: Doc<"jobListings">[],
	visibleOrderIds: ReadonlySet<Id<"jobListingOrders">>,
): Promise<TimelineItem[]> {
	const entries = await Promise.all(
		listings.map(async (listing): Promise<TimelineItem[]> => {
			const item = await ctx.db
				.query("jobListingOrderItems")
				.withIndex("by_jobListingId", (q) => q.eq("jobListingId", listing._id))
				.first();
			if (item && visibleOrderIds.has(item.orderId)) return [];
			return [
				{
					id: `listing-${listing._id}`,
					at: listing.publishedAt ?? listing._creationTime,
					label: `Stillingsannonse: ${listing.title}`,
					detail: describeListing(listing),
					href: `/job-listings/${listing._id}`,
					dateLabel: getListingDateLabel(listing),
				},
			];
		}),
	);
	return entries.flat();
}

async function loadInvoiceHistory(
	ctx: QueryCtx,
	sources: InvoiceSource[],
): Promise<TimelineItem[]> {
	const entries = await Promise.all(
		sources.map(async (source): Promise<TimelineItem[]> => {
			const invoice = await findInvoice(ctx, source);
			if (!invoice) return [];
			const resolution = await resolveInvoice(ctx, invoice);
			const text = resolution.kind === "ready" ? `: ${resolution.details.invoiceText}` : "";
			return [
				{
					id: `invoice-${invoice._id}`,
					at: invoice.sentAt ?? invoice.serviceAt,
					label: `Faktura${text}`,
					detail: invoiceStatusLabels[invoice.status],
					href: buildInvoicePath(invoice._id),
				},
			];
		}),
	);
	return entries.flat();
}

function buildRequestHistory(requests: Doc<"companyUpdateRequests">[]): TimelineItem[] {
	return requests.map((request) => ({
		id: `request-${request._id}`,
		at: request.decidedAt ?? request._creationTime,
		label: requestStatusLabels[request.status],
		detail: Object.keys(request.changes)
			.map((field) => changeFieldLabels[field as keyof typeof changeFieldLabels])
			.join(", "),
		dateLabel: request.decidedAt ? "Avgjort" : "Sendt inn",
	}));
}

export const getHistory = query({
	args: { companyId: v.id("companies") },
	handler: async (ctx, { companyId }) => {
		const user = await requireRole(ctx, internalRoles);
		const company = await ctx.db.get(companyId);
		if (!company) return [];

		const [events, applications, orders, listings, ...requestsByStatus] = await Promise.all([
			ctx.db
				.query("events")
				.withIndex("by_hostingCompany_and_eventStart", (q) => q.eq("hostingCompany", companyId))
				.order("desc")
				.take(LIMIT),
			ctx.db
				.query("companyApplications")
				.withIndex("by_orgNumber", (q) => q.eq("orgNumber", String(company.orgNumber)))
				.order("desc")
				.take(LIMIT),
			ctx.db
				.query("jobListingOrders")
				.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
				.order("desc")
				.take(LIMIT),
			loadListings(ctx, companyId),
			...(["pending", "approved", "rejected"] as const).map((status) =>
				ctx.db
					.query("companyUpdateRequests")
					.withIndex("by_companyId_and_status", (q) =>
						q.eq("companyId", companyId).eq("status", status),
					)
					.order("desc")
					.take(LIMIT),
			),
		]);

		const requests = requestsByStatus.flat();
		const invoiceSources: InvoiceSource[] = (await hasUserRole(ctx, user._id, adminRoles))
			? [
					...orders.map(({ _id }) => ({ kind: "jobListingOrder" as const, orderId: _id })),
					...applications.map(({ _id }) => ({
						kind: "companyApplication" as const,
						applicationId: _id,
					})),
				]
			: [];
		const timeline: TimelineItem[] = [
			{ id: `company-${companyId}`, at: company._creationTime, label: "Bedrift registrert" },
			...(await loadApplicationHistory(ctx, applications)),
			...(await loadEventHistory(ctx, events)),
			...buildOrderHistory(orders),
			...(await loadInvoiceHistory(ctx, invoiceSources)),
			...(await loadListingHistory(ctx, listings, new Set(orders.map((order) => order._id)))),
			...buildRequestHistory(requests),
		];
		timeline.sort((a, b) => b.at - a.at);
		return timeline.slice(0, 200);
	},
});

export async function findPreviousReport(ctx: QueryCtx, event: Doc<"events">) {
	const events = ctx.db
		.query("events")
		.withIndex("by_hostingCompany_and_eventStart", (q) =>
			q.eq("hostingCompany", event.hostingCompany).lt("eventStart", event.eventStart),
		)
		.order("desc");
	for (const previousEvent of await events.take(LIMIT)) {
		const campaign = await findLatestCampaign(ctx, previousEvent._id);
		const report = campaign && (await findCampaignReport(ctx, campaign._id));
		if (report?.status === "approved") return { event: previousEvent, report };
	}
	return null;
}
