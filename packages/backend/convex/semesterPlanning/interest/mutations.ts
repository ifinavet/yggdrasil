import { companyInterestSchema } from "@workspace/shared/semester/interest";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import { mutation } from "../../_generated/server";
import { rateLimiter } from "../rateLimits";

export const register = mutation({
	args: { companyName: v.string(), email: v.string(), website: v.optional(v.string()) },
	returns: v.null(),
	handler: async (ctx, { website, ...answers }) => {
		// Answer a filled-in honeypot like a success, so bots learn nothing.
		if (website?.trim()) return null;

		const parsed = companyInterestSchema.safeParse(answers);
		if (!parsed.success) {
			throw new ConvexError(parsed.error.issues[0]?.message ?? "Skjemaet er ikke gyldig.");
		}

		const perEmail = await rateLimiter.limit(ctx, "registerInterest", {
			key: parsed.data.email.toLowerCase(),
		});
		const overall = await rateLimiter.limit(ctx, "registerInterestGlobal");
		if (!perEmail.ok || !overall.ok) {
			throw new ConvexError(
				"Det har kommet mange henvendelser på kort tid. Vent litt, og prøv igjen om en stund.",
			);
		}

		await ctx.db.insert("companyInterests", { companyName: parsed.data.companyName });
		await ctx.scheduler.runAfter(
			0,
			internal.semesterPlanning.interest.emails.sendInterestEmail,
			parsed.data,
		);
		return null;
	},
});
