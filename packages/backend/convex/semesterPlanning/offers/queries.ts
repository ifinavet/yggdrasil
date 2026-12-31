import { isActiveStatus } from "@workspace/shared/semester/labels";
import { v } from "convex/values";
import { query } from "../../functions";
import { semesterTerm, venue } from "../schema";
import { buildTermsLink, requireSemester } from "../semesters/helper";
import { findOfferByToken, listRequestableDates } from "./helper";

export const getByToken = query({
	args: { token: v.string() },
	returns: v.union(
		v.object({ state: v.literal("unknown") }),
		v.object({
			state: v.union(
				v.literal("pending"),
				v.literal("accepted"),
				v.literal("new_date_requested"),
				v.literal("declined"),
				v.literal("superseded"),
				v.literal("inactive"),
			),
			companyName: v.string(),
			semester: v.object({ year: v.number(), term: semesterTerm }),
			date: v.string(),
			productId: v.id("products"),
			maxStudents: v.number(),
			venue,
			termsUrl: v.optional(v.string()),
			respondedAt: v.optional(v.number()),
			requestedDates: v.optional(v.array(v.string())),
			openDates: v.optional(v.array(v.string())),
		}),
	),
	handler: async (ctx, { token }) => {
		const offer = await findOfferByToken(ctx, token);
		const application = offer ? await ctx.db.get(offer.applicationId) : null;
		if (!offer || !application) return { state: "unknown" as const };

		const semester = await requireSemester(ctx, application.semesterId);
		const isCurrent =
			offer.status === "accepted"
				? application.status === "confirmed"
				: isActiveStatus(application.status);
		const offerState =
			offer.status === "declined" || isCurrent ? offer.status : ("inactive" as const);
		const openDates =
			offerState === "pending"
				? (await listRequestableDates(ctx, application)).filter((date) => date !== offer.date)
				: undefined;

		return {
			state: offerState,
			companyName: application.registry.name,
			semester: { year: semester.year, term: semester.term },
			date: offer.date,
			productId: offer.productId,
			maxStudents: offer.maxStudents,
			venue: application.venue,
			...(buildTermsLink(semester) ? { termsUrl: buildTermsLink(semester) } : {}),
			...(offer.respondedAt ? { respondedAt: offer.respondedAt } : {}),
			...(offer.requestedDates ? { requestedDates: offer.requestedDates } : {}),
			...(openDates ? { openDates } : {}),
		};
	},
});
