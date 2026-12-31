import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { withDeleted } from "../../deletions/database";
import type { QueryCtx } from "../../functions";

export type Membership = Pick<Doc<"internals">, "groupId">;

export async function findGroupName(ctx: QueryCtx, { groupId }: Membership) {
	return (groupId && (await withDeleted(ctx).get(groupId))?.name) ?? "";
}

export function findOfferedGroup(ctx: QueryCtx, { reviewedGroupId }: Doc<"admissionApplications">) {
	return findGroupName(ctx, { groupId: reviewedGroupId });
}

export async function requireGroupByName(
	ctx: QueryCtx,
	name: string,
	{ groupId }: Membership = {},
): Promise<Membership> {
	if (!name) return { groupId: undefined };
	const group = await ctx.db
		.query("internalGroups")
		.withIndex("by_name", (q) => q.eq("name", name))
		.first();
	if (group) return { groupId: group._id };
	if (name === (await findGroupName(ctx, { groupId }))) return { groupId };
	throw new ConvexError(`Gruppen «${name}» finnes ikke. Legg den til under Grupper først.`);
}
