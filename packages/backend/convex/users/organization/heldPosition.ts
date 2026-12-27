import { NO_POSITION } from "@workspace/shared/organization/position";
import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { withDeleted } from "../../deletions/database";
import type { QueryCtx } from "../../functions";

type Holder = Pick<Doc<"internals">, "positionId">;

export const UNRANKED = Number.MAX_SAFE_INTEGER;

export function isOnBoard({ positionId }: Holder) {
	return positionId !== undefined;
}

export async function heldPosition(
	ctx: QueryCtx,
	{ positionId }: Holder,
): Promise<{ name: string; email?: string; rank?: number }> {
	const position = positionId && (await withDeleted(ctx).get(positionId));
	if (!position) return { name: NO_POSITION };
	return { name: position.name, email: position.email, rank: position.rank };
}

export async function positionByName(ctx: QueryCtx, name: string) {
	return await ctx.db
		.query("boardPositions")
		.withIndex("by_name", (q) => q.eq("name", name))
		.first();
}

export async function choosePosition(ctx: QueryCtx, name: string) {
	const position = await positionByName(ctx, name.trim());
	if (!position)
		throw new ConvexError(`Vervet «${name}» finnes ikke. Legg det til under Verv først.`);
	return { positionId: position._id };
}
