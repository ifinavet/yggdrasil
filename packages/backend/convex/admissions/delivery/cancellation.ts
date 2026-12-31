import { v } from "convex/values";
import { internalMutation } from "../../functions";
import { startDelivery } from "./workflow";

export const queueStalePublishCleanup = internalMutation({
	args: {
		periodId: v.id("admissionPeriods"),
		interviewId: v.id("admissionInterviews"),
		publishedRevision: v.number(),
		recipient: v.optional(v.string()),
	},
	handler: async (ctx, { periodId, interviewId, publishedRevision, recipient }) => {
		const [period, interview] = await Promise.all([ctx.db.get(periodId), ctx.db.get(interviewId)]);
		if (!period || interview?.periodId !== periodId) return false;
		const isWithdrawal =
			interview.status === "discarded" && interview.revision === publishedRevision + 1;
		if (!isWithdrawal && interview.status !== "cancelled") return false;
		if (isWithdrawal) await ctx.db.patch(interviewId, { status: "cancelled" });
		const inviteDelivery = await ctx.db
			.query("admissionDeliveries")
			.withIndex("by_idempotencyKey", (q) =>
				q.eq("idempotencyKey", `admission:interview:${interviewId}:${publishedRevision}:invite`),
			)
			.unique();
		const now = Date.now();
		const isSilent = period.status === "closing" && now >= period.retentionAt;
		const notifyApplicant = inviteDelivery !== null && !isSilent;
		await startDelivery(ctx, {
			kind: "cancel_interview",
			periodId,
			applicationId: interview.applicationId,
			interviewId,
			revision: interview.revision,
			idempotencyKey: `late-publish-cancel:${interviewId}:${interview.revision}`,
			dueAt: now,
			notifyApplicant,
			recipient: notifyApplicant ? recipient : undefined,
			silent: isSilent,
			...(isWithdrawal && { withdrawal: isWithdrawal }),
		});
		return true;
	},
});
