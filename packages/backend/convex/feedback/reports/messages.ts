import { feedbackTokenSchema } from "@workspace/shared/feedback";
import { v } from "convex/values";
import { isLocalDevelopment } from "../../auth/local";
import { getOrganizerEmails } from "../../events/queries";
import { internalMutation, internalQuery } from "../../functions";
import { hashLinkToken } from "../../lib/tokens";
import { sendCompanyEmail } from "../../mail/company";
import { loadFeedbackSignature } from "../delivery/emailContext";
import { feedbackSender } from "../delivery/queue";

export const buildReportSubject = (eventTitle: string) => `Rapport fra ${eventTitle}`;

export const getDelivery = internalQuery({
	args: { reportId: v.id("feedbackReports") },
	handler: async (ctx, { reportId }) => {
		const report = await ctx.db.get(reportId);
		return report?.status === "approved" && !report.emailId && report.deliveryStatus === "pending"
			? {
					eventTitle: report.eventTitle,
					eventStart: report.eventStart,
					signature: await loadFeedbackSignature(ctx, report.eventId),
				}
			: null;
	},
});
export const enqueue = internalMutation({
	args: { reportId: v.id("feedbackReports"), token: v.string(), html: v.string(), url: v.string() },
	handler: async (ctx, args): Promise<void> => {
		const report = await ctx.db.get(args.reportId);
		if (report?.status !== "approved" || report.emailId || report.deliveryStatus !== "pending")
			return;
		if (Date.now() >= report.retentionAt) {
			await ctx.db.patch(report._id, { deliveryStatus: "failed" });
			return;
		}
		const token = feedbackTokenSchema.parse(args.token);
		const key = `feedback-report:${report._id}:${report.revision}:${report.deliveryAttempt ?? 0}`;
		const { providerId: emailId } = await sendCompanyEmail(ctx, {
			companyId: (await ctx.db.get(report.eventId))?.hostingCompany,
			...feedbackSender,
			replyTo: [(await loadFeedbackSignature(ctx, report.eventId)).email],
			to: report.recipientEmail,
			bcc: await getOrganizerEmails(ctx, report.eventId, report.recipientEmail),
			subject: buildReportSubject(report.eventTitle),
			html: args.html,
			idempotencyKey: key,
		});
		await ctx.db.patch(report._id, {
			tokenHash: await hashLinkToken(token),
			emailId,
			deliveryStatus: "queued",
		});
		if (isLocalDevelopment())
			await ctx.db.insert("feedbackReportLocalEmails", {
				reportId: report._id,
				to: report.recipientEmail,
				url: args.url,
				html: args.html,
			});
	},
});
export const failed = internalMutation({
	args: { reportId: v.id("feedbackReports") },
	handler: async (ctx, { reportId }) => {
		const report = await ctx.db.get(reportId);
		if (report?.status === "approved" && !report.emailId)
			await ctx.db.patch(reportId, { deliveryStatus: "failed" });
	},
});
