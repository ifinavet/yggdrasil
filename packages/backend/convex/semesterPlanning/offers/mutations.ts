import { MISSING_PRODUCT } from "@workspace/shared/semester/application";
import { MAX_OFFER_COMMENT_LENGTH, MAX_REQUESTED_DATES } from "@workspace/shared/semester/limits";
import { ConvexError, v } from "convex/values";
import { mutation } from "../../_generated/server";
import { generateLinkToken } from "../../lib/tokens";
import { findProduct } from "../../products/helpers";
import { requireEditorActor, transitionApplicationStatus } from "../applicationLifecycle";
import { requireApplication } from "../applications/helper";
import { declineReason } from "../schema";
import { requireSemester, termsLink } from "../semesters/helper";
import {
	findLatestOffer,
	findOfferByToken,
	requestableDates,
	requireAnswerableOffer,
} from "./helper";

const NEW_DATE_ALREADY_REQUESTED_MESSAGE =
	"Dere har allerede bedt om en annen dato. Vi sender et nytt tilbud.";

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
		if (!product) throw new ConvexError(MISSING_PRODUCT);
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
		if (offer.status === "new_date_requested")
			throw new ConvexError(NEW_DATE_ALREADY_REQUESTED_MESSAGE);

		const semester = await requireSemester(ctx, application.semesterId);
		await ctx.db.patch(offer._id, {
			status: "accepted",
			respondedAt: Date.now(),
			...(termsLink(semester) ? { acceptedTermsUrl: termsLink(semester) } : {}),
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
		if (offer.status === "new_date_requested")
			throw new ConvexError(NEW_DATE_ALREADY_REQUESTED_MESSAGE);

		const wanted = [...new Set(dates)];
		if (wanted.length < 1 || wanted.length > MAX_REQUESTED_DATES) {
			throw new ConvexError("Velg mellom én og ti datoer.");
		}
		const trimmed = comment?.trim();
		if (trimmed && trimmed.length > MAX_OFFER_COMMENT_LENGTH) {
			throw new ConvexError(`Kommentaren kan ha høyst ${MAX_OFFER_COMMENT_LENGTH} tegn.`);
		}

		const open = new Set(await requestableDates(ctx, application));
		if (!wanted.every((date) => open.has(date))) {
			throw new ConvexError("Velg blant datoene i semesteret.");
		}

		await ctx.db.patch(offer._id, {
			status: "new_date_requested",
			respondedAt: Date.now(),
			requestedDates: wanted,
		});
		await transitionApplicationStatus(
			ctx,
			application,
			"new_date_requested",
			{ type: "company" },
			{
				offerId: offer._id,
				...(trimmed ? { comment: trimmed } : {}),
			},
		);

		return null;
	},
});

export const decline = mutation({
	args: { token: v.string(), comment: v.optional(v.string()), reason: v.optional(declineReason) },
	returns: v.null(),
	handler: async (ctx, { token, comment, reason }) => {
		const found = await findOfferByToken(ctx, token);
		if (found?.status === "declined") return null;

		const { offer, application } = await requireAnswerableOffer(ctx, found);
		if (offer.status === "accepted") {
			throw new ConvexError(
				"Dere har allerede godtatt tilbudet. Ta kontakt med bedriftskontakten for å avlyse.",
			);
		}
		if (application.status !== "offer_sent" && application.status !== "new_date_requested") {
			throw new ConvexError("Tilbudet gjelder ikke lenger.");
		}

		const trimmed = comment?.trim();
		if (trimmed && trimmed.length > MAX_OFFER_COMMENT_LENGTH) {
			throw new ConvexError(`Kommentaren kan ha høyst ${MAX_OFFER_COMMENT_LENGTH} tegn.`);
		}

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
			{ offerId: offer._id, ...(trimmed ? { comment: trimmed } : {}) },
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
		const trimmed = comment.trim();
		if (!trimmed) throw new ConvexError("Skriv hvordan bedriften bekreftet.");

		const latest = await findLatestOffer(ctx, applicationId);
		const unanswered =
			latest?.status === "pending" || latest?.status === "new_date_requested" ? latest : null;

		await transitionApplicationStatus(ctx, application, "confirmed", actor, {
			...(unanswered ? { offerId: unanswered._id } : {}),
			comment: trimmed,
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
		const trimmed = comment.trim();
		if (!trimmed) throw new ConvexError("Skriv hvordan bedriften takket nei.");

		const latest = await findLatestOffer(ctx, applicationId);
		const unanswered =
			latest?.status === "pending" || latest?.status === "new_date_requested" ? latest : null;

		await transitionApplicationStatus(ctx, application, "declined", actor, {
			...(unanswered ? { offerId: unanswered._id } : {}),
			comment: trimmed,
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
