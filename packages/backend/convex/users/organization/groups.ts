import { groupSchema } from "@workspace/shared/organization/group";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import {
	adminRoles,
	findLinkedUserId,
	hasUserRole,
	internalRoles,
	requireRole,
} from "../../auth/accessRights";
import { deletionReceipt, softDelete } from "../../deletions/softDelete";
import type { MutationCtx, QueryCtx } from "../../functions";
import { mutation, query } from "../../functions";
import { findAccountByEmail, findUsersByEmail } from "../../iam/accounts";
import { parseOrThrow } from "../../lib/validators";

export const MAX_INTERNAL_GROUPS = 100;

export async function listUserGroups(
	ctx: QueryCtx,
	userId: Id<"users">,
	member: Pick<Doc<"internals">, "groupId"> | null,
) {
	const linkedUserId = await findLinkedUserId(ctx, userId);
	const groups = await ctx.db
		.query("internalGroups")
		.withIndex("by_name")
		.take(MAX_INTERNAL_GROUPS);
	return groups
		.map((group) => ({
			...group,
			isMember: group._id === member?.groupId,
			isLeader:
				group.leader !== undefined && (group.leader === userId || group.leader === linkedUserId),
		}))
		.filter(({ isMember, isLeader }) => isMember || isLeader);
}

async function requireSharedAddress(ctx: QueryCtx, email: string) {
	const [account, [user]] = await Promise.all([
		findAccountByEmail(ctx, email),
		findUsersByEmail(ctx, [email]),
	]);
	if (account || user)
		throw new ConvexError("Adressen tilhører en person. Bruk en felles adresse for gruppen.");
}

export async function requireUniqueName(
	ctx: MutationCtx,
	name: string,
	except?: Id<"internalGroups">,
) {
	const existing = await ctx.db
		.query("internalGroups")
		.withIndex("by_name", (q) => q.eq("name", name))
		.take(2);
	if (existing.some((group) => group._id !== except))
		throw new ConvexError("Gruppenavnet er allerede i bruk.");
}

async function hasMembers(ctx: QueryCtx, { _id }: Doc<"internalGroups">) {
	const [member, invited] = await Promise.all([
		ctx.db
			.query("internals")
			.withIndex("by_groupId", (q) => q.eq("groupId", _id))
			.first(),
		ctx.db
			.query("memberAccounts")
			.withIndex("by_stage", (q) => q.eq("stage", "onboarding"))
			.filter((q) => q.eq(q.field("groupId"), _id))
			.first(),
	]);
	return Boolean(member ?? invited);
}

async function hasReferences(ctx: QueryCtx | MutationCtx, group: Doc<"internalGroups">) {
	const [applications, reviewedApplications] = await Promise.all([
		ctx.db
			.query("admissionApplications")
			.withIndex("by_group", (q) => q.eq("group", group._id))
			.take(1),
		ctx.db
			.query("admissionApplications")
			.withIndex("by_reviewedGroupId", (q) => q.eq("reviewedGroupId", group._id))
			.take(1),
	]);
	return Boolean(applications.length || reviewedApplications.length);
}

export const list = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		return await ctx.db.query("internalGroups").withIndex("by_name").take(MAX_INTERNAL_GROUPS);
	},
});

async function requireGroupCapacity(ctx: QueryCtx) {
	const groups = await ctx.db
		.query("internalGroups")
		.withIndex("by_name")
		.take(MAX_INTERNAL_GROUPS);
	if (groups.length >= MAX_INTERNAL_GROUPS)
		throw new ConvexError("Maksimalt antall arbeidsgrupper er nådd.");
}

export const save = mutation({
	args: {
		groupId: v.optional(v.id("internalGroups")),
		name: v.string(),
		description: v.string(),
		email: v.optional(v.string()),
		leader: v.optional(v.union(v.id("users"), v.null())),
	},
	handler: async (ctx, args) => {
		await requireRole(ctx, adminRoles);
		const group = args.groupId ? await ctx.db.get(args.groupId) : null;
		if (args.groupId && !group) throw new ConvexError("Fant ikke arbeidsgruppen.");
		const { name, description, email } = parseOrThrow(
			groupSchema,
			{ ...args, email: args.email ?? group?.email ?? "" },
			"Ugyldig gruppe.",
		);
		if (email && email !== group?.email) await requireSharedAddress(ctx, email);
		await requireUniqueName(ctx, name, group?._id);
		if (group) {
			if (name !== group.name && (await hasReferences(ctx, group)))
				throw new ConvexError("Gruppenavnet kan ikke endres mens søkere bruker gruppen.");
		} else await requireGroupCapacity(ctx);
		if (args.leader && !(await hasUserRole(ctx, args.leader, internalRoles)))
			throw new ConvexError("Gruppelederen må være et aktivt internt medlem.");
		const fields = {
			name,
			description,
			email: email || undefined,
			leader: args.leader === undefined ? group?.leader : (args.leader ?? undefined),
		};
		if (!group) return ctx.db.insert("internalGroups", fields);
		await ctx.db.patch(group._id, fields);
		return group._id;
	},
});

export const remove = mutation({
	args: { groupId: v.id("internalGroups") },
	returns: v.union(deletionReceipt, v.null()),
	handler: async (ctx, { groupId }) => {
		const user = await requireRole(ctx, adminRoles);
		const group = await ctx.db.get(groupId);
		if (!group) return null;
		if (group.leader || (await hasMembers(ctx, group)) || (await hasReferences(ctx, group)))
			throw new ConvexError("Flytt medlemmer og søkere til en annen gruppe før du sletter den.");
		return await softDelete(ctx, {
			kind: "internalGroup",
			actor: user._id,
			rows: { internalGroups: [group] },
		});
	},
});
