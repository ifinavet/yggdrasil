import { hasEventText } from "@workspace/shared/events/checklist";
import { osloToday, termOfDay } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import { hideDeletedFromWriter, withDeleted } from "../deletions/database";
import type { MutationCtx, QueryCtx } from "../functions";
import { migrations } from "../migrations";

type SlugSource = Pick<Doc<"events">, "title" | "eventStart">;

const PLACEHOLDER_SLUG = /-tbd-/;

function simpleHash(str: string): string {
	const hash = Math.abs(str.split("").reduce((a, b) => (a << 5) - a + (b.codePointAt(0) || 0), 0));
	const result = hash.toString(36).toUpperCase();
	return result.length < 4 ? result.padStart(4, "0").substring(0, 4) : result.substring(0, 4);
}

export function eventSlug({ title, eventStart }: SlugSource): string {
	let slugTitle = title
		.normalize("NFD")
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, "-");

	if (slugTitle.length === 0) slugTitle = simpleHash(title).toLowerCase();

	const { year, term } = termOfDay(osloToday(eventStart));
	const termPrefix = term === "autumn" ? "h" : "v";

	return `${termPrefix}${String(year).slice(2)}-${slugTitle}-${simpleHash(title)}`;
}

export async function findEventBySlug(ctx: QueryCtx, slug: string): Promise<Doc<"events"> | null> {
	const sharing = () => ctx.db.query("events").withIndex("by_slug", (q) => q.eq("slug", slug));
	const published = await sharing()
		.filter((q) => q.eq(q.field("published"), true))
		.first();
	return published ?? (await sharing().first());
}

async function findAnyEventBySlug(ctx: MutationCtx, slug: string): Promise<Doc<"events"> | null> {
	return await withDeleted(ctx)
		.query("events")
		.withIndex("by_slug", (q) => q.eq("slug", slug))
		.first();
}

async function uniqueSlug(ctx: MutationCtx, source: SlugSource): Promise<string> {
	const base = eventSlug(source);
	let slug = base;
	let suffix = 2;
	while (await findAnyEventBySlug(ctx, slug)) {
		slug = `${base}-${suffix}`;
		suffix++;
	}
	return slug;
}

export async function newSlug(
	ctx: MutationCtx,
	eventId: Id<"events">,
	source: SlugSource,
): Promise<string> {
	return hasEventText(source.title) ? await uniqueSlug(ctx, source) : eventId;
}

async function mayHaveBeenPublished(ctx: MutationCtx, event: Doc<"events">): Promise<boolean> {
	if (event.published || event.wasPublished || event.externalEvent) return true;
	const traces = await Promise.all([
		ctx.db
			.query("feedbackCampaigns")
			.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
			.first(),
		ctx.db
			.query("eventRegistrationOpenNotices")
			.withIndex("by_eventId_and_registrationOpens", (q) => q.eq("eventId", event._id))
			.first(),
		ctx.db
			.query("registrations")
			.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
			.first(),
	]);
	return traces.some((trace) => trace !== null);
}

async function keepsSlug(ctx: MutationCtx, event: Doc<"events">, slug: string): Promise<boolean> {
	if (slug === event._id) return false;
	const holder = (await findEventBySlug(ctx, slug)) ?? (await findAnyEventBySlug(ctx, slug));
	if (holder?._id !== event._id) return false;
	return !PLACEHOLDER_SLUG.test(slug) || (await mayHaveBeenPublished(ctx, event));
}

export async function ownSlug(
	ctx: MutationCtx,
	event: Doc<"events">,
	source: SlugSource = event,
): Promise<string> {
	if (event.slug && (await keepsSlug(ctx, event, event.slug))) return event.slug;
	return await newSlug(ctx, event._id, source);
}

export const repairSlugs = migrations.define({
	table: "events",
	batchSize: 20,
	migrateOne: async (ctx, event) => {
		const slug = await ownSlug({ ...ctx, db: hideDeletedFromWriter(ctx.db) }, event);
		if (slug !== event.slug) return { slug };
	},
});
