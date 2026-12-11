import { FIRST_INSIGHT_START } from "@workspace/shared/insight";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { type ActionCtx, internalAction, internalMutation } from "../_generated/server";
import { refreshEventStats } from "./stats";

export const INSIGHT_BACKFILL_BATCH = 5;

export const backfillInsightBatch = internalMutation({
	args: { cursor: v.union(v.string(), v.null()), until: v.number() },
	handler: async (ctx, { cursor, until }) => {
		const page = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) =>
				q.gte("eventStart", FIRST_INSIGHT_START).lte("eventStart", until),
			)
			.paginate({ numItems: INSIGHT_BACKFILL_BATCH, cursor });
		for (const event of page.page) await refreshEventStats(ctx, event._id);
		return { cursor: page.continueCursor, isDone: page.isDone, refreshed: page.page.length };
	},
});

export async function runInsightBackfill(ctx: ActionCtx, until: number) {
	let cursor: string | null = null;
	let refreshed = 0;
	for (;;) {
		const batch: { cursor: string; isDone: boolean; refreshed: number } = await ctx.runMutation(
			internal.engagement.insightBackfill.backfillInsightBatch,
			{ cursor, until },
		);
		refreshed += batch.refreshed;
		if (batch.isDone) return refreshed;
		cursor = batch.cursor;
	}
}

export const backfillInsight = internalAction({
	args: {},
	handler: async (ctx) => await runInsightBackfill(ctx, Date.now()),
});
