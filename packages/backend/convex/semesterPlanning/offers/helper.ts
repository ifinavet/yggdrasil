import { isActiveStatus } from "@workspace/shared/semester/labels";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../functions";
import { LINK_TOKEN_LENGTH } from "../../lib/tokens";
import { listSemesterDates } from "../semesters/helper";

export async function findOfferByToken(
	ctx: QueryCtx | MutationCtx,
	token: string,
): Promise<Doc<"companyApplicationOffers"> | null> {
	if (token.length !== LINK_TOKEN_LENGTH) return null;

	return await ctx.db
		.query("companyApplicationOffers")
		.withIndex("by_linkToken", (q) => q.eq("linkToken", token))
		.unique();
}

export async function findLatestOffer(
	ctx: QueryCtx | MutationCtx,
	applicationId: Id<"companyApplications">,
): Promise<Doc<"companyApplicationOffers"> | null> {
	return await ctx.db
		.query("companyApplicationOffers")
		.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
		.order("desc")
		.first();
}

export async function findUnansweredOffer(
	ctx: QueryCtx | MutationCtx,
	applicationId: Id<"companyApplications">,
): Promise<Doc<"companyApplicationOffers"> | null> {
	const latest = await findLatestOffer(ctx, applicationId);
	return latest?.status === "pending" || latest?.status === "new_date_requested" ? latest : null;
}

export async function requireAnswerableOffer(
	ctx: MutationCtx,
	offer: Doc<"companyApplicationOffers"> | null,
): Promise<{ offer: Doc<"companyApplicationOffers">; application: Doc<"companyApplications"> }> {
	const application = offer ? await ctx.db.get(offer.applicationId) : null;
	if (!offer || !application) throw new ConvexError("Fant ikke tilbudet.");

	const latest = await findLatestOffer(ctx, application._id);
	if (
		offer.status === "superseded" ||
		latest?._id !== offer._id ||
		!isActiveStatus(application.status)
	) {
		throw new ConvexError("Tilbudet gjelder ikke lenger.");
	}

	return { offer, application };
}

export async function supersedePendingOffers(
	ctx: MutationCtx,
	applicationId: Id<"companyApplications">,
): Promise<number> {
	const offers = await ctx.db
		.query("companyApplicationOffers")
		.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
		.collect();

	const pending = offers.filter((offer) => offer.status === "pending");
	await Promise.all(pending.map((offer) => ctx.db.patch(offer._id, { status: "superseded" })));

	return pending.length;
}

const MAX_CONFIRMED = 200;

export async function listRequestableDates(
	ctx: QueryCtx | MutationCtx,
	application: Doc<"companyApplications">,
): Promise<string[]> {
	const confirmedApplications = await ctx.db
		.query("companyApplications")
		.withIndex("by_semesterId_and_status", (q) =>
			q.eq("semesterId", application.semesterId).eq("status", "confirmed"),
		)
		.take(MAX_CONFIRMED);
	const confirmedDates = new Set(
		confirmedApplications
			.filter((other) => other._id !== application._id)
			.map((other) => other.assignedDate),
	);
	return (await listSemesterDates(ctx, application.semesterId))
		.filter((date) => date.closedLabel === undefined && !confirmedDates.has(date.date))
		.map((date) => date.date);
}
