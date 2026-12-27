import { NO_POSITION } from "@workspace/shared/organization/position";
import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { withDeleted } from "../../deletions/database";
import type { QueryCtx } from "../../functions";

type Holder = Pick<Doc<"internals">, "positionId" | "position" | "positionEmail" | "rank">;

export const UNRANKED = Number.MAX_SAFE_INTEGER;

export const NO_POSITION_TEXT = {
	position: undefined,
	positionEmail: undefined,
	rank: undefined,
} as const;

export function positionText({ position }: Pick<Holder, "position">) {
	const name = position?.trim();
	return name === NO_POSITION ? undefined : name || undefined;
}

export function isOnBoard(member: Holder) {
	return member.positionId !== undefined || positionText(member) !== undefined;
}

export async function heldPosition(
	ctx: QueryCtx,
	member: Holder,
): Promise<{ name: string; email?: string; rank?: number }> {
	const position = member.positionId && (await withDeleted(ctx).get(member.positionId));
	if (position) return { name: position.name, email: position.email, rank: position.rank };
	const name = positionText(member);
	if (!name) return { name: NO_POSITION };
	return { name, email: member.positionEmail || undefined, rank: member.rank };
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
	return { ...NO_POSITION_TEXT, positionId: position._id };
}
