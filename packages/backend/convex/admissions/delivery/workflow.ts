import { vResultValidator, vWorkflowId } from "@convex-dev/workflow";
import { ConvexError, type Infer, v } from "convex/values";
import { parse } from "convex-helpers/validators";
import { components, internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { internalMutation, type MutationCtx, mutation, type QueryCtx } from "../../functions";
import { workflow } from "../../lib/workflow";
import { finishClose } from "../lifecycle";
import { MAX_APPLICATIONS } from "../rules";
import { operationValidator } from "../schema";

export type Operation = Infer<typeof operationValidator>;

export const deliver = workflow
	.define({ args: { operation: operationValidator } })
	.handler(async (step, { operation }): Promise<void> => {
		await step.runAction(
			internal.admissions.delivery.actions.execute,
			{ operation },
			{
				runAt: operation.dueAt,
				retry: { maxAttempts: 8, initialBackoffMs: 60_000, base: 2 },
			},
		);
	});

export function findWorkflowByKey(ctx: QueryCtx | MutationCtx, idempotencyKey: string) {
	return ctx.db
		.query("admissionWorkflows")
		.withIndex("by_idempotencyKey", (q) => q.eq("idempotencyKey", idempotencyKey))
		.unique();
}

export async function startDelivery(ctx: MutationCtx, operation: Operation) {
	const existing = await findWorkflowByKey(ctx, operation.idempotencyKey);
	if (existing) return existing._id;
	const workflowId = await workflow.start(
		ctx,
		internal.admissions.delivery.workflow.deliver,
		{ operation },
		{
			onComplete: internal.admissions.delivery.workflow.completed,
			context: operation.idempotencyKey,
		},
	);
	return ctx.db.insert("admissionWorkflows", {
		kind: operation.kind,
		periodId: operation.periodId,
		idempotencyKey: operation.idempotencyKey,
		workflowId,
	});
}

export async function readOperation(
	ctx: QueryCtx | MutationCtx,
	admissionWorkflow: Doc<"admissionWorkflows">,
) {
	const { workflow: run } = await ctx.runQuery(components.workflow.workflow.getStatus, {
		workflowId: admissionWorkflow.workflowId,
	});
	const { operation } = parse(v.object({ operation: operationValidator }), run.args);
	return {
		...operation,
		...admissionWorkflow,
		createdAt: admissionWorkflow._creationTime,
		state: run.runResult?.kind ?? ("inProgress" as const),
		lastError: run.runResult?.kind === "failed" ? run.runResult.error : undefined,
	};
}

export async function listActiveOperations(
	ctx: QueryCtx | MutationCtx,
	periodId: Id<"admissionPeriods">,
) {
	const workflows = await ctx.db
		.query("admissionWorkflows")
		.withIndex("by_periodId_and_completedAt", (q) =>
			q.eq("periodId", periodId).eq("completedAt", undefined),
		)
		.take(MAX_APPLICATIONS * 20 + 1);
	if (workflows.length > MAX_APPLICATIONS * 20)
		throw new ConvexError("For mange utsendinger i opptaket.");
	return Promise.all(workflows.map((admissionWorkflow) => readOperation(ctx, admissionWorkflow)));
}

export const completed = internalMutation({
	args: { workflowId: vWorkflowId, result: vResultValidator, context: v.string() },
	handler: async (ctx, { workflowId, result, context: idempotencyKey }): Promise<void> => {
		const admissionWorkflow = await findWorkflowByKey(ctx, idempotencyKey);
		const period = admissionWorkflow ? await ctx.db.get(admissionWorkflow.periodId) : null;
		if (!period) {
			await workflow.cleanup(ctx, workflowId);
			return;
		}
		if (admissionWorkflow && result.kind !== "failed")
			await ctx.db.patch(admissionWorkflow._id, { completedAt: Date.now() });
		if (result.kind === "failed") {
			const { workflow: run } = await ctx.runQuery(components.workflow.workflow.getStatus, {
				workflowId,
			});
			const { operation } = parse(v.object({ operation: operationValidator }), run.args);
			await ctx.runMutation(internal.admissions.internal.reportFailure, { operation });
		}
		if (period.status === "closing") await finishClose(ctx, period);
	},
});

export const retry = mutation({
	args: { idempotencyKey: v.string() },
	handler: async (ctx, { idempotencyKey }) => {
		await requireRole(ctx, adminRoles);
		const admissionWorkflow = await findWorkflowByKey(ctx, idempotencyKey);
		if (!admissionWorkflow) return { queued: false };
		if ((await workflow.status(ctx, admissionWorkflow.workflowId)).type !== "failed")
			return { queued: false };
		await workflow.restart(ctx, admissionWorkflow.workflowId, { from: 0 });
		return { queued: true };
	},
});
