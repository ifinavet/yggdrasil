import { toPlainText } from "@react-email/render";
import { renderMarkdown } from "@workspace/shared/markdown";
import {
	convertOsloDateTime,
	DATE_PATTERNS,
	DAY_MS,
	formatOsloDate,
	getOsloDay,
} from "@workspace/shared/time";
import type { Doc, Id } from "../../_generated/dataModel";
import { listInternalNames } from "../../boardMeetings/straffepils";
import { MAX_FOOD_ITEMS } from "../../events/food";
import type { QueryCtx } from "../../functions";
import { findInvoice } from "../../invoicing/schedule";
import { MAX_PRODUCTS } from "../../products/helpers";
import { eventSearchInput, RECENT_DAYS, searchEvents } from "../eventSearch";
import {
	buildTextInput,
	dateInput,
	getChange,
	requireMatch,
	requireNameMatch,
	requirePersonMatch,
} from "./define";

const MAX_COMPANIES = 50;
const PUBLISH_LABELS = ["Ikke publisert", "Publisert"];

export const companyInput = buildTextInput(200).describe("Navnet på bedriften.");

export async function findCompany(ctx: QueryCtx, name: string) {
	const companies = await ctx.db
		.query("companies")
		.withSearchIndex("search_name", (q) => q.search("name", name))
		.take(MAX_COMPANIES);
	return requireNameMatch(
		companies,
		(company) => company.name,
		name,
		"Fant ikke bedriften. Sjekk navnet i get_companies. Nye bedrifter opprettes med companies.create.",
	);
}

export async function findInternal(ctx: QueryCtx, name: string) {
	return requirePersonMatch(
		await listInternalNames(ctx),
		name,
		"Fant ingen interne med det navnet. Spør brukeren om hele navnet.",
	);
}

export async function findFoodItem(ctx: QueryCtx, name: string) {
	const foodItems = await ctx.db.query("foodItems").take(MAX_FOOD_ITEMS);
	const names = foodItems.map((foodItem) => foodItem.name).join(", ");
	return requireNameMatch(
		foodItems,
		(foodItem) => foodItem.name,
		name,
		`Fant ikke matvalget. Valgene er ${names || "tomme"}. Nye legges til med events.addFood.`,
	);
}

export async function findProduct(ctx: QueryCtx, name: string) {
	const products = await ctx.db.query("products").withIndex("by_sortOrder").take(MAX_PRODUCTS);
	const names = products.map((product) => product.name).join(", ");
	return requireNameMatch(
		products,
		(product) => product.name,
		name,
		`Fant ikke produktet. Produktene er ${names}.`,
	);
}

export const MISSING_FOOD_ERROR = "Arrangementet mangler mat. Spør brukeren hva som skal serveres.";

export const eventTarget = {
	event: eventSearchInput,
	eventDate: dateInput
		.optional()
		.describe("Datoen arrangementet har nå. Bruk den når flere passer."),
};

type EventTarget = { event: string; eventDate?: string };

const requireEventMatch = (events: readonly Doc<"events">[]) =>
	requireMatch(
		events,
		({ title, eventStart }) => `${title}, ${getOsloDay(eventStart)}`,
		"Fant ikke arrangementet. Sjekk navnet i get_events.",
	);

export const findEvent = async (ctx: QueryCtx, target: EventTarget, earliestStart: number) =>
	requireEventMatch(await searchEvents(ctx, target, earliestStart));

export const findRecentEvent = (ctx: QueryCtx, target: EventTarget) =>
	findEvent(ctx, target, Date.now() - RECENT_DAYS * DAY_MS);

export async function findUpcomingOrRecentEvent(ctx: QueryCtx, target: EventTarget) {
	const now = Date.now();
	const events = await searchEvents(ctx, target, now - RECENT_DAYS * DAY_MS);
	const upcomingEvents = events.filter(({ eventStart }) => eventStart > now);
	return requireEventMatch(upcomingEvents.length > 0 ? upcomingEvents : events);
}

export async function hasPendingInvoice(ctx: QueryCtx, applicationId: Id<"companyApplications">) {
	const invoice = await findInvoice(ctx, { kind: "companyApplication", applicationId });
	return invoice?.status === "pending";
}

export const getEventPath = ({ _id }: Doc<"events">) => `/events/${_id}`;

export const formatDateTime = (timestamp: number) =>
	formatOsloDate(timestamp, DATE_PATTERNS.weekdayDateTime);

export const updateDateTime = (timestamp: number, date?: string, time?: string) =>
	date || time
		? convertOsloDateTime(
				date ?? getOsloDay(timestamp),
				time ?? formatOsloDate(timestamp, DATE_PATTERNS.time),
			)
		: timestamp;

export const formatHtml = (html: string) => toPlainText(html).trim();

export function getMarkdownChange(label: string, currentHtml: string, newText?: string) {
	if (!newText || renderMarkdown(newText).trim() === currentHtml.trim()) return [];
	const currentText = formatHtml(currentHtml);
	return currentText === newText
		? [{ label: `${label} med ny formatering`, to: newText }]
		: getChange(label, currentText, newText);
}

export const getPublishState = (
	{ title, published }: { title: string; published: boolean },
	isPublished: boolean,
) => ({
	title: `${isPublished ? "Publiser" : "Avpubliser"} ${title}`,
	changes:
		published === isPublished
			? []
			: [
					{
						label: "Synlighet",
						from: PUBLISH_LABELS[Number(published)],
						to: PUBLISH_LABELS[Number(isPublished)] ?? "",
					},
				],
});
