import { Resend } from "@convex-dev/resend";
import { COMPANY_CONTACT_EMAIL, INFO_EMAIL } from "@workspace/shared/constants/contact";
import { companyInterestSchema } from "@workspace/shared/semester/interest";
import { ConvexError, v } from "convex/values";
import { components, internal } from "../../_generated/api";
import { internalMutation, internalQuery, mutation } from "../../_generated/server";
import { isLocalDevelopment } from "../../auth/local";
import { rateLimiter } from "../rateLimits";

const resend = new Resend(components.resend, { testMode: false });

export const register = mutation({
	args: { companyName: v.string(), email: v.string(), website: v.optional(v.string()) },
	returns: v.null(),
	handler: async (ctx, { website, ...answers }) => {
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

		await ctx.db.insert("companyInterestHistory", { companyName: parsed.data.companyName });
		const email = parsed.data.email.toLowerCase();
		const existing = await ctx.db
			.query("companyInterest")
			.withIndex("by_email", (q) => q.eq("email", email))
			.first();
		if (existing) await ctx.db.patch(existing._id, { companyName: parsed.data.companyName });
		else await ctx.db.insert("companyInterest", { companyName: parsed.data.companyName, email });

		await ctx.scheduler.runAfter(
			0,
			internal.semesterPlanning.interest.emails.sendInterestEmail,
			parsed.data,
		);
		return null;
	},
});

const MAX_INTERESTED = 500;

export const forOpening = internalQuery({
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
			if (!(await ctx.db.get(id))) continue;
			if (isLocalDevelopment()) console.log(`Søknadene er åpne, sier ifra til ${to}.`);
			else {
				await resend.sendEmail(ctx, {
					from: `Navet <${INFO_EMAIL}>`,
					replyTo: [COMPANY_CONTACT_EMAIL],
					to,
					subject,
					html,
				});
			}
			await ctx.db.delete(id);
		}
		return null;
	},
});
