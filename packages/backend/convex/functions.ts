import { customCtx, customMutation, customQuery } from "convex-helpers/server/customFunctions";
import {
	type MutationCtx as RawMutationCtx,
	internalMutation as rawInternalMutation,
	internalQuery as rawInternalQuery,
	mutation as rawMutation,
	query as rawQuery,
} from "./_generated/server";
import {
	type GuardedDatabaseWriter,
	hideDeletedFromReader,
	hideDeletedFromWriter,
} from "./deletions/database";

export {
	type ActionCtx,
	action,
	type DatabaseReader,
	httpAction,
	internalAction,
	type QueryCtx,
} from "./_generated/server";

export type MutationCtx = Omit<RawMutationCtx, "db"> & { db: GuardedDatabaseWriter };

const reading = customCtx((ctx: { db: Parameters<typeof hideDeletedFromReader>[0] }) => ({
	db: hideDeletedFromReader(ctx.db),
}));
const writing = customCtx((ctx: { db: RawMutationCtx["db"] }) => ({
	db: hideDeletedFromWriter(ctx.db),
}));

export const query = customQuery(rawQuery, reading);
export const internalQuery = customQuery(rawInternalQuery, reading);
export const mutation = customMutation(rawMutation, writing);
export const internalMutation = customMutation(rawInternalMutation, writing);
