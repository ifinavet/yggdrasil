import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { query } from "../../functions";
import { findLatestCampaign } from "../delivery/campaigns";
import { canViewReport, requireReportAccess } from "./access";
import { loadCompanyReport } from "./company";
import { findCampaignReport } from "./helpers";

export const getEventReport = query({
	args: { eventId: v.id("events") },
	handler: async (ctx, { eventId }) => {
		const canView = await canViewReport(ctx);
		if (!canView) return { enabled: false, canView } as const;
		const campaign = await findLatestCampaign(ctx, eventId);
		if (!campaign) return null;
		const report = await findCampaignReport(ctx, campaign._id);
		return {
			enabled: true as const,
			campaignId: campaign._id,
			campaignStatus: campaign.status,
			report: report
				? {
						...report,
						isClosed: Date.now() >= report.retentionAt,
						companyLogoUrl: report.companyLogoId
							? await ctx.storage.getUrl(report.companyLogoId)
							: null,
					}
				: null,
		};
	},
});

export const getCompanyReport = query({
	args: { reportId: v.id("feedbackReports") },
	handler: async (ctx, { reportId }) => {
		await requireReportAccess(ctx);
		const report = await ctx.db.get(reportId);
		return report && (await loadCompanyReport(ctx, report));
	},
});

export const getReportAnswers = query({
	args: { reportId: v.id("feedbackReports"), paginationOpts: paginationOptsValidator },
	handler: async (ctx, { reportId, paginationOpts }) => {
		const report = await ctx.db.get(reportId);
		if (!report) throw new ConvexError("Rapporten finnes ikke.");
		await requireReportAccess(ctx);
		const result = await ctx.db
			.query("feedbackReportAnswers")
			.withIndex("by_reportId", (index) => index.eq("reportId", reportId))
			.paginate({
				...paginationOpts,
				numItems: Math.min(paginationOpts.numItems, 100),
				maximumBytesRead: 512 * 1024,
			});
		return {
			...result,
			page: result.page.map((answer) => ({
				id: answer._id,
				fieldKey: answer.fieldKey,
				text: answer.text,
				visible: answer.visible,
			})),
		};
	},
});
