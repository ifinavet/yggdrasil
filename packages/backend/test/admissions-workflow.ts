import { components, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../convex/_generated/server";
import {
	findWorkflowByKey,
	type Operation,
	readOperation,
	startDelivery,
} from "../convex/admissions/delivery/workflow";
import type { TestBackend } from "./fixtures";

export async function loadOperations(ctx: QueryCtx) {
	const workflows = await ctx.db.query("admissionWorkflows").collect();
	return await Promise.all(
		workflows.map((admissionWorkflow) => readOperation(ctx, admissionWorkflow)),
	);
}
export async function loadPeriodOperations(ctx: QueryCtx, periodId: Id<"admissionPeriods">) {
	const workflows = await ctx.db
		.query("admissionWorkflows")
		.withIndex("by_periodId", (q) => q.eq("periodId", periodId))
		.collect();
	return await Promise.all(
		workflows.map((admissionWorkflow) => readOperation(ctx, admissionWorkflow)),
	);
}
export async function findOperationByKey(ctx: QueryCtx, key: string) {
	const workflow = await findWorkflowByKey(ctx, key);
	return workflow ? readOperation(ctx, workflow) : null;
}
export async function findFirstOperation(
	ctx: QueryCtx,
	periodId: Id<"admissionPeriods">,
	kind: Operation["kind"],
) {
	return (
		(await loadPeriodOperations(ctx, periodId)).find((operation) => operation.kind === kind) ?? null
	);
}
export async function stageOperation(
	ctx: MutationCtx,
	input: Operation & { state?: "inProgress" | "success" | "failed" | "canceled" },
) {
	const { state, ...operation } = input;
	const id = await startDelivery(ctx, operation);
	if (state && state !== "inProgress") {
		const admissionWorkflow = await ctx.db.get(id);
		if (!admissionWorkflow) throw new Error("Missing workflow reference");
		const { workflow } = await ctx.runQuery(components.workflow.workflow.getStatus, {
			workflowId: admissionWorkflow.workflowId,
		});
		let runResult: NonNullable<typeof workflow.runResult>;
		if (state === "success") runResult = { kind: "success", returnValue: null };
		else if (state === "failed") runResult = { kind: "failed", error: "Provider unavailable" };
		else runResult = { kind: "canceled" };
		await ctx.runMutation(components.workflow.workflow.complete, {
			workflowId: admissionWorkflow.workflowId,
			generationNumber: workflow.generationNumber,
			runResult,
		});
	}
	return id;
}
export async function loadOperationArgs(t: TestBackend, key: string): Promise<Operation> {
	const job = await t.run((ctx) => findOperationByKey(ctx, key));
	if (!job) throw new Error(`Missing operation ${key}`);
	const { _id, _creationTime, workflowId, createdAt, completedAt, state, lastError, ...operation } =
		job;
	return operation;
}
export async function loadDeliveryContext(t: TestBackend, key: string) {
	return t.query(internal.admissions.internal.deliveryContext, {
		operation: await loadOperationArgs(t, key),
	});
}
export async function finishOperation(t: TestBackend, key: string, failure?: string) {
	const operation = await loadOperationArgs(t, key);
	if (!failure) await t.mutation(internal.admissions.internal.completeDelivery, { operation });
	await t.run(async (ctx) => {
		const admissionWorkflow = await findWorkflowByKey(ctx, key);
		if (!admissionWorkflow) return;
		const { workflow } = await ctx.runQuery(components.workflow.workflow.getStatus, {
			workflowId: admissionWorkflow.workflowId,
		});
		if (!workflow.runResult)
			await ctx.runMutation(components.workflow.workflow.complete, {
				workflowId: admissionWorkflow.workflowId,
				generationNumber: workflow.generationNumber,
				runResult: failure
					? { kind: "failed", error: failure }
					: { kind: "success", returnValue: null },
			});
	});
}
