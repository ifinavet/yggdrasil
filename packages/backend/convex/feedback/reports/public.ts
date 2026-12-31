import { feedbackTokenSchema } from "@workspace/shared/feedback";
import type { CompanyReportData } from "@workspace/shared/feedback/report";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { action, internalQuery } from "../../functions";
import { hashLinkToken } from "../../lib/tokens";
import { loadCompanyReport } from "./company";

export const readReport = internalQuery({
	args: { token: v.string(), now: v.number() },
	handler: async (ctx, { token, now }) => {
		if (!feedbackTokenSchema.safeParse(token).success) return null;
		const tokenHash = await hashLinkToken(token);
		const report = await ctx.db
			.query("feedbackReports")
			.withIndex("by_tokenHash", (index) => index.eq("tokenHash", tokenHash))
			.unique();
		if (report?.status !== "approved" || now >= report.retentionAt) return null;
		const campaign = await ctx.db.get(report.campaignId);
		if (!campaign || campaign.retainedAt !== undefined) return null;
		return await loadCompanyReport(ctx, report);
	},
});
export const resolveReport = action({
	args: { token: v.string() },
	handler: async (ctx, { token }): Promise<CompanyReportData | null> =>
		await ctx.runQuery(internal.feedback.reports.public.readReport, { token, now: Date.now() }),
});
