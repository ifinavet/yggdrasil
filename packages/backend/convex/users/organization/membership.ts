import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";

export type Membership = Pick<Doc<"internals">, "groupId" | "group">;

const NO_GROUP: Membership = { groupId: undefined, group: undefined };

export async function groupName(ctx: QueryCtx, { groupId, group = "" }: Membership) {
	return groupId ? ((await ctx.db.get(groupId))?.name ?? "") : group;
}

export function offeredGroup(
	ctx: QueryCtx,
	{ reviewedGroupId, reviewedGroup }: Doc<"admissionApplications">,
) {
	return groupName(ctx, { groupId: reviewedGroupId, group: reviewedGroup });
}

export async function chooseGroup(
	ctx: QueryCtx,
	name: string,
	current: Membership = NO_GROUP,
): Promise<Membership> {
	if (!name) return NO_GROUP;
	const group = await ctx.db
		.query("internalGroups")
		.withIndex("by_name", (q) => q.eq("name", name))
		.first();
	if (group) return { groupId: group._id, group: undefined };
	if (name === current.group) return { groupId: undefined, group: name };
	throw new ConvexError(`Gruppen «${name}» finnes ikke. Legg den til under Grupper først.`);
}
