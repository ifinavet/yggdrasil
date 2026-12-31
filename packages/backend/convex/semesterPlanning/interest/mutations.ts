import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { companyInterestSchema } from "@workspace/shared/semester/interest";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import { isLocalDevelopment } from "../../auth/local";
import { findCompanyByName } from "../../companies/helper";
import { internalMutation, internalQuery, mutation } from "../../functions";
import { NAVET_SENDER } from "../../lib/emailAddress";
import { parseOrThrow } from "../../lib/validators";
import { sendCompanyEmail } from "../../mail/company";
import { rateLimiter } from "../rateLimits";
import { MAX_INTERESTED } from "../rules";

export const register = mutation({
	args: { companyName: v.string(), email: v.string(), website: v.optional(v.string()) },
	returns: v.null(),
	handler: async (ctx, { website, ...answers }) => {
		if (website?.trim()) return null;

		const interest = parseOrThrow(companyInterestSchema, answers, "Skjemaet er ikke gyldig.");

		const emailLimit = await rateLimiter.limit(ctx, "registerInterest", {
			key: interest.email.toLowerCase(),
		});
		const globalLimit = await rateLimiter.limit(ctx, "registerInterestGlobal");
		if (!emailLimit.ok || !globalLimit.ok) {
			throw new ConvexError(
				"Det har kommet mange henvendelser på kort tid. Vent litt, og prøv igjen om en stund.",
			);
		}

		const { companyName } = interest;
		await ctx.db.insert("companyInterestHistory", { companyName });
		const companyId = (await findCompanyByName(ctx, companyName))?._id;
		const email = interest.email.toLowerCase();
		const existing = await ctx.db
			.query("companyInterest")
			.withIndex("by_email", (q) => q.eq("email", email))
			.first();
		if (existing) await ctx.db.patch(existing._id, { companyName, companyId });
		else await ctx.db.insert("companyInterest", { companyName, email, companyId });

		await ctx.scheduler.runAfter(
			0,
			internal.semesterPlanning.interest.emails.sendInterestEmail,
			interest,
		);
		return null;
	},
});

export const getOpeningNotice = internalQuery({
	args: { semesterId: v.id("semesters") },
	returns: v.union(
		v.null(),
		v.object({
			term: v.union(v.literal("spring"), v.literal("autumn")),
			year: v.number(),
			applicationDeadline: v.string(),
			companies: v.array(
				v.object({
					_id: v.id("companyInterest"),
					companyName: v.string(),
					email: v.string(),
				}),
			),
		}),
	),
	handler: async (ctx, { semesterId }) => {
		const semester = await ctx.db.get(semesterId);
		if (semester?.status !== "open" || !semester.applicationDeadline) return null;
		const companies = await ctx.db.query("companyInterest").take(MAX_INTERESTED);
		return {
			term: semester.term,
			year: semester.year,
			applicationDeadline: semester.applicationDeadline,
			companies: companies.map(({ _id, companyName, email }) => ({ _id, companyName, email })),
		};
	},
});

export const notify = internalMutation({
	args: {
		subject: v.string(),
		emails: v.array(v.object({ id: v.id("companyInterest"), to: v.string(), html: v.string() })),
	},
	returns: v.null(),
	handler: async (ctx, { subject, emails }) => {
		for (const { id, to, html } of emails) {
			const interest = await ctx.db.get(id);
			if (!interest) continue;
			if (isLocalDevelopment()) console.log(`Søknadene er åpne, sier ifra til ${to}.`);
			await sendCompanyEmail(ctx, {
				companyId: interest.companyId,
				from: NAVET_SENDER,
				replyTo: [COMPANY_CONTACT_EMAIL],
				to,
				subject,
				html,
				idempotencyKey: `interest:${id}`,
			});
			await ctx.db.delete(id);
		}
		return null;
	},
});

export { getOpeningNotice as forOpening };
