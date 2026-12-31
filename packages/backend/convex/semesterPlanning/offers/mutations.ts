import { MISSING_PRODUCT_MESSAGE } from "@workspace/shared/semester/application";
import { MAX_OFFER_COMMENT_LENGTH, MAX_REQUESTED_DATES } from "@workspace/shared/semester/limits";
import { ConvexError, v } from "convex/values";
import { mutation } from "../../functions";
import { generateLinkToken } from "../../lib/tokens";
import { findProduct } from "../../products/helpers";
import { requireEditorActor, transitionApplicationStatus } from "../applicationLifecycle";
import { requireApplication } from "../applications/helper";
import { declineReason } from "../schema";
import { buildTermsLink, requireSemester } from "../semesters/helper";
import {
	findLatestOffer,
	findOfferByToken,
	findUnansweredOffer,
	listRequestableDates,
	requireAnswerableOffer,
} from "./helper";

const PENDING_DATE_MESSAGE = "Dere har allerede bedt om en annen dato. Vi sender et nytt tilbud.";

function trimCompanyComment(comment: string | undefined) {
	const trimmedComment = comment?.trim();
	if (trimmedComment && trimmedComment.length > MAX_OFFER_COMMENT_LENGTH) {
		throw new ConvexError(`Kommentaren kan ha høyst ${MAX_OFFER_COMMENT_LENGTH} tegn.`);
	}
	return trimmedComment;
}

export const sendOffer = mutation({
	args: { applicationId: v.id("companyApplications") },
	returns: v.object({ offerId: v.id("companyApplicationOffers"), linkToken: v.string() }),
	handler: async (ctx, { applicationId }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		if (!application.assignedDate) {
			throw new ConvexError("Gi søknaden en dato før du sender tilbud.");
		}
		const semester = await requireSemester(ctx, application.semesterId);
		if (semester.status === "closed") throw new ConvexError("Semesteret er stengt.");

		const latest = await findLatestOffer(ctx, applicationId);
		if (latest?.status === "pending") return { offerId: latest._id, linkToken: latest.linkToken };

		const product = await findProduct(ctx, application);
		if (!product) throw new ConvexError(MISSING_PRODUCT_MESSAGE);
		const linkToken = generateLinkToken();
		const offerId = await ctx.db.insert("companyApplicationOffers", {
			applicationId,
			date: application.assignedDate,
			productId: product._id,
			maxStudents: application.maxStudents,
			linkToken,
			sentAt: Date.now(),
			sentBy: actor.userId,
			productPriceOre: product.unitPriceOre,
			status: "pending",
		});

		await transitionApplicationStatus(ctx, application, "offer_sent", actor, { offerId });

		return { offerId, linkToken };
	},
});

export const accept = mutation({
	args: { token: v.string(), acceptTerms: v.boolean() },
	returns: v.null(),
	handler: async (ctx, { token, acceptTerms }) => {
		if (!acceptTerms) throw new ConvexError("Du må godta standardvilkårene for å godta datoen.");

		const { offer, application } = await requireAnswerableOffer(
			ctx,
			await findOfferByToken(ctx, token),
		);
		if (offer.status === "accepted") return null;
		if (offer.status === "new_date_requested") throw new ConvexError(PENDING_DATE_MESSAGE);

		const semester = await requireSemester(ctx, application.semesterId);
		await ctx.db.patch(offer._id, {
			status: "accepted",
			respondedAt: Date.now(),
			...(buildTermsLink(semester) ? { acceptedTermsUrl: buildTermsLink(semester) } : {}),
		});
		await transitionApplicationStatus(
			ctx,
			application,
			"confirmed",
			{ type: "company" },
			{ offerId: offer._id },
		);

		return null;
	},
});

export const requestNewDate = mutation({
	args: { token: v.string(), dates: v.array(v.string()), comment: v.optional(v.string()) },
	returns: v.null(),
	handler: async (ctx, { token, dates, comment }) => {
		const { offer, application } = await requireAnswerableOffer(
			ctx,
			await findOfferByToken(ctx, token),
		);
		if (offer.status === "accepted") throw new ConvexError("Dere har allerede godtatt tilbudet.");
		if (offer.status === "new_date_requested") throw new ConvexError(PENDING_DATE_MESSAGE);

		const uniqueDates = [...new Set(dates)];
		if (uniqueDates.length < 1 || uniqueDates.length > MAX_REQUESTED_DATES) {
			throw new ConvexError("Velg mellom én og ti datoer.");
		}
		const trimmedComment = trimCompanyComment(comment);

		const openDates = new Set(await listRequestableDates(ctx, application));
		if (!uniqueDates.every((date) => openDates.has(date))) {
			throw new ConvexError("Velg blant datoene i semesteret.");
		}

		await ctx.db.patch(offer._id, {
			status: "new_date_requested",
			respondedAt: Date.now(),
			requestedDates: uniqueDates,
		});
		await transitionApplicationStatus(
			ctx,
			application,
			"new_date_requested",
			{ type: "company" },
			{
				offerId: offer._id,
				...(trimmedComment ? { comment: trimmedComment } : {}),
			},
		);

		return null;
	},
});

export const decline = mutation({
	args: { token: v.string(), comment: v.optional(v.string()), reason: v.optional(declineReason) },
	returns: v.null(),
	handler: async (ctx, { token, comment, reason }) => {
		const offerLookup = await findOfferByToken(ctx, token);
		if (offerLookup?.status === "declined") return null;

		const { offer, application } = await requireAnswerableOffer(ctx, offerLookup);
		if (offer.status === "accepted") {
			throw new ConvexError(
				"Dere har allerede godtatt tilbudet. Ta kontakt med bedriftskontakten for å avlyse.",
			);
		}
		if (application.status !== "offer_sent" && application.status !== "new_date_requested") {
			throw new ConvexError("Tilbudet gjelder ikke lenger.");
		}

		const trimmedComment = trimCompanyComment(comment);

		await ctx.db.patch(offer._id, {
			status: "declined",
			respondedAt: Date.now(),
			...(reason ? { declineReason: reason } : {}),
		});
		await transitionApplicationStatus(
			ctx,
			application,
			"declined",
			{ type: "company" },
			{ offerId: offer._id, ...(trimmedComment ? { comment: trimmedComment } : {}) },
		);
		return null;
	},
});

export const confirmManually = mutation({
	args: { applicationId: v.id("companyApplications"), comment: v.string() },
	returns: v.null(),
	handler: async (ctx, { applicationId, comment }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		const trimmedComment = comment.trim();
		if (!trimmedComment) throw new ConvexError("Skriv hvordan bedriften bekreftet.");

		const unanswered = await findUnansweredOffer(ctx, applicationId);

		await transitionApplicationStatus(ctx, application, "confirmed", actor, {
			...(unanswered ? { offerId: unanswered._id } : {}),
			comment: trimmedComment,
		});
		if (unanswered) {
			await ctx.db.patch(unanswered._id, { status: "accepted", respondedAt: Date.now() });
		}
		return null;
	},
});

export const declineManually = mutation({
	args: {
		applicationId: v.id("companyApplications"),
		comment: v.string(),
		reason: v.optional(declineReason),
	},
	returns: v.null(),
	handler: async (ctx, { applicationId, comment, reason }) => {
		const actor = await requireEditorActor(ctx);
		const application = await requireApplication(ctx, applicationId);
		const trimmedComment = comment.trim();
		if (!trimmedComment) throw new ConvexError("Skriv hvordan bedriften takket nei.");

		const unanswered = await findUnansweredOffer(ctx, applicationId);

		await transitionApplicationStatus(ctx, application, "declined", actor, {
			...(unanswered ? { offerId: unanswered._id } : {}),
			comment: trimmedComment,
		});
		if (unanswered) {
			await ctx.db.patch(unanswered._id, {
				status: "declined",
				respondedAt: Date.now(),
				...(reason ? { declineReason: reason } : {}),
			});
		}
		return null;
	},
});
