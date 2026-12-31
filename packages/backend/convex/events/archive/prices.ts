import { priceArchiveSchema } from "@workspace/shared/events/archived-prices";
import { convertKronerToOre, isEventProduct } from "@workspace/shared/products";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { getUnfilteredWriter } from "../../deletions/database";
import { action, internalMutation, internalQuery, mutation, query } from "../../functions";
import { parseOrThrow } from "../../lib/validators";
import { toProductSnapshot } from "../../products/sales";
import { productSnapshot } from "../../products/schema";
import { isArchivedEvent, listImportedEvents, splitBatches } from "./helper";

const pricedEvent = v.object({
	eventKey: v.string(),
	product: productSnapshot,
	guessed: v.optional(v.boolean()),
});

const priceOutcome = v.union(v.literal("priced"), v.literal("kept"), v.literal("missing"));
type PriceOutcome = typeof priceOutcome.type;

const priceImportResult = v.object({
	priced: v.number(),
	kept: v.number(),
	missing: v.array(v.string()),
});

export const loadProductSnapshots = internalQuery({
	args: { names: v.array(v.string()) },
	returns: v.array(productSnapshot),
	handler: async (ctx, { names }) => {
		const products = await Promise.all(
			names.map((name) =>
				ctx.db
					.query("products")
					.withIndex("by_name", (q) => q.eq("name", name))
					.first(),
			),
		);
		const eventProducts = products.flatMap((product) =>
			product && isEventProduct(product) ? [product] : [],
		);
		const productNames = new Set(eventProducts.map(({ name }) => name));
		const unknownNames = names.filter((name) => !productNames.has(name));
		if (unknownNames.length > 0)
			throw new ConvexError(`Fant ikke arrangementsproduktet: ${unknownNames.join(", ")}.`);
		return eventProducts.map(toProductSnapshot);
	},
});

export const storePrices = internalMutation({
	args: { events: v.array(pricedEvent) },
	returns: v.array(priceOutcome),
	handler: async (ctx, { events }) =>
		await Promise.all(
			events.map(async ({ eventKey, product, guessed }): Promise<PriceOutcome> => {
				const event = await ctx.db
					.query("events")
					.withIndex("by_importKey", (q) => q.eq("importKey", eventKey))
					.first();
				if (!event || !isArchivedEvent(event)) return "missing";
				if (event.product) return "kept";
				await ctx.db.patch(event._id, { product, productGuessed: guessed });
				return "priced";
			}),
		),
});

export const countPricedEvents = query({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const events = await listImportedEvents(ctx);
		return events.filter(({ product }) => product).length;
	},
});

export const importPrices = action({
	args: { archive: v.any() },
	returns: priceImportResult,
	handler: async (ctx, args): Promise<typeof priceImportResult.type> => {
		await ctx.runQuery(internal.events.archive.helper.requireAdmin, {});
		const { prices } = parseOrThrow(priceArchiveSchema, args.archive, "Filen er ugyldig.");
		const snapshots = await ctx.runQuery(internal.events.archive.prices.loadProductSnapshots, {
			names: [...new Set(prices.map(({ product }) => product))],
		});
		const snapshotByName = new Map(snapshots.map((snapshot) => [snapshot.name, snapshot]));
		const events = prices.map(({ eventKey, product, priceKroner, guessed }) => ({
			eventKey,
			product: {
				...(snapshotByName.get(product) as typeof productSnapshot.type),
				unitPriceOre: convertKronerToOre(priceKroner),
			},
			guessed: guessed || undefined,
		}));
		const outcomes: PriceOutcome[] = [];
		for (const batch of splitBatches(events))
			outcomes.push(
				...(await ctx.runMutation(internal.events.archive.prices.storePrices, { events: batch })),
			);
		const countOutcomes = (outcome: PriceOutcome) =>
			outcomes.filter((candidate) => candidate === outcome).length;
		return {
			priced: countOutcomes("priced"),
			kept: countOutcomes("kept"),
			missing: events
				.filter((_, index) => outcomes[index] === "missing")
				.map(({ eventKey }) => eventKey),
		};
	},
});

export const removePrices = mutation({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const events = await listImportedEvents(ctx);
		const pricedEvents = events.filter((event) => isArchivedEvent(event) && event.product);
		for (const { _id } of pricedEvents)
			await getUnfilteredWriter(ctx).patch(_id, { product: undefined, productGuessed: undefined });
		return pricedEvents.length;
	},
});
