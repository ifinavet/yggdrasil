import { calculateJobListingSales, type Sale } from "@workspace/shared/products";
import { getEventSemester } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { isActiveSponsor, type Sponsorship } from "../companies/sponsorship";
import { isArchivedEvent, isArchivedListing } from "../events/archive/helper";
import { type QueryCtx, query } from "../functions";
import { requireProduct } from "./helpers";

export const MAX_SOLD_ITEMS = 4000;

type SalesCompany = { name: string; sponsorship: Sponsorship | null; excluded: boolean };

export async function loadSalesCompanies(ctx: QueryCtx, ids: Iterable<Id<"companies">>) {
	const uniqueIds = [...new Set(ids)];
	const companies = await Promise.all(uniqueIds.map((id) => ctx.db.get(id)));
	return new Map<string, SalesCompany>(
		uniqueIds.map((id, index) => {
			const company = companies[index];
			return [
				id,
				{
					name: company?.name ?? "Ukjent bedrift",
					sponsorship: company ?? null,
					excluded: company?.excludedFromRevenue ?? false,
				},
			];
		}),
	);
}

export function buildEventSales(
	events: readonly Doc<"events">[],
	companies: Map<string, SalesCompany>,
): Sale[] {
	const sold = events.flatMap((event) =>
		event.published && event.product ? [{ event, product: event.product }] : [],
	);
	return sold.map(({ event, product }) => {
		const company = companies.get(event.hostingCompany) as SalesCompany;
		const isArchived = isArchivedEvent(event);
		return {
			...getEventSemester(event.eventStart),
			productId: product.productId,
			productName: product.name,
			category: event.externalEvent ? "external_event" : "event",
			companyId: event.hostingCompany,
			companyName: company.name,
			excluded: company.excluded,
			quantity: 1,
			revenueOre:
				!isArchived && isActiveSponsor(company.sponsorship, event.eventStart)
					? 0
					: (product.unitPriceOre ?? 0),
			guessed: event.productGuessed ?? false,
			soldAt: event.eventStart,
			...(isArchived && { isArchived }),
		};
	});
}

export async function loadListingSales(
	ctx: QueryCtx,
	listings: readonly Doc<"jobListings">[],
	companies: Map<string, SalesCompany>,
	calculateSales: typeof calculateJobListingSales = calculateJobListingSales,
): Promise<Sale[]> {
	const listingsByProduct = new Map<Id<"products">, Doc<"jobListings">[]>();
	for (const listing of listings) {
		const isSold = listing.published || isArchivedListing(listing);
		if (!isSold || !listing.product) continue;
		const group = listingsByProduct.get(listing.product.productId) ?? [];
		group.push(listing);
		listingsByProduct.set(listing.product.productId, group);
	}

	const groups = [...listingsByProduct];
	const products = await Promise.all(groups.map(([productId]) => requireProduct(ctx, productId)));
	const sales: Sale[] = [];
	for (const [index, [productId, productListings]] of groups.entries()) {
		const product = products[index] as Doc<"products">;
		sales.push(
			...calculateSales(
				productListings.map((listing) => {
					const company = companies.get(listing.company) as SalesCompany;
					const soldAt = listing.publishedAt ?? listing._creationTime;
					return {
						...getEventSemester(soldAt),
						companyId: listing.company,
						companyName: company.name,
						excluded: company.excluded,
						sponsored: isActiveSponsor(company.sponsorship, soldAt),
						soldAt,
						guessed: listing.productGuessed ?? false,
						listingType: listing.type,
					};
				}),
				{
					productId,
					productName: product.name,
					category: "job_listing",
					volumeTiers: product.volumeTiers ?? [],
				},
			),
		);
	}
	return sales;
}

export const sales = query({
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const events = await ctx.db
			.query("events")
			.withIndex("by_eventStart")
			.order("desc")
			.take(MAX_SOLD_ITEMS);
		const listings = await ctx.db
			.query("jobListings")
			.withIndex("by_deadline")
			.order("desc")
			.take(MAX_SOLD_ITEMS);
		const companies = await loadSalesCompanies(ctx, [
			...events.map((event) => event.hostingCompany),
			...listings.map((listing) => listing.company),
		]);

		return [
			...buildEventSales(
				events.filter((event) => !isArchivedEvent(event)),
				companies,
			),
			...(await loadListingSales(ctx, listings, companies)),
		];
	},
});
