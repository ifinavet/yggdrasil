import { CONTACT_FIELDS, contactSchemas } from "@workspace/shared/organization/contact";
import type { MemberField } from "@workspace/shared/organization/history";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, internalRoles, requireRole, userHasRole } from "../../auth/accessRights";
import { mutation, type QueryCtx, query } from "../../functions";
import { literalUnion, parseOrThrow } from "../../lib/validators";
import { onboardingContact } from "./former";
import { internalForCaller } from "./helper";
import { withChanges } from "./history";

const ADMIN_FIELDS: readonly MemberField[] = ["termEndsOn", "role", "semesterPlanAccess"];
const memberIds = v.union(v.id("internals"), v.id("memberAccounts"));

async function joinedChange(ctx: QueryCtx, { userId, _creationTime }: Doc<"internals">) {
	const account = await ctx.db
		.query("memberAccounts")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
	return { changedBy: account?.invitedBy, changedAt: _creationTime };
}

async function editableContact(ctx: QueryCtx, memberId: Id<"internals"> | Id<"memberAccounts">) {
	const caller = await requireRole(ctx, internalRoles);
	const own = await internalForCaller(ctx, caller._id);
	if (own?._id !== memberId) await requireRole(ctx, adminRoles);

	const internalId = ctx.db.normalizeId("internals", memberId);
	const internalMember = internalId && (await ctx.db.get(internalId));
	if (internalMember) {
		return { caller, member: internalMember, joined: await joinedChange(ctx, internalMember) };
	}

	const accountId = ctx.db.normalizeId("memberAccounts", memberId);
	const account = accountId && (await ctx.db.get(accountId));
	if (account?.stage !== "onboarding") throw new ConvexError("Fant ikke det interne medlemmet.");
	return {
		caller,
		member: await onboardingContact(ctx, account),
		joined: { changedBy: account.invitedBy, changedAt: account._creationTime },
	};
}

export const save = mutation({
	args: { memberId: memberIds, field: literalUnion(CONTACT_FIELDS), value: v.string() },
	returns: v.null(),
	handler: async (ctx, { memberId, field, value }) => {
		const { caller, member } = await editableContact(ctx, memberId);
		const { contact = {}, contactHistory } = member;
		const before = contact[field];
		const after = value.trim()
			? parseOrThrow(contactSchemas[field], value, "Ugyldig verdi.")
			: undefined;
		if (before !== after) {
			await ctx.db.patch(memberId, {
				contact: { ...contact, [field]: after },
				contactHistory: withChanges(
					contactHistory,
					{ [field]: before },
					{ [field]: after },
					caller._id,
				),
			});
		}
		return null;
	},
});

export const history = query({
	args: { memberId: memberIds },
	handler: async (ctx, { memberId }) => {
		const { caller, member, joined } = await editableContact(ctx, memberId);
		const { contact = {}, contactHistory = [] } = member;
		const recorded = contactHistory.some(({ field }) => field === "joined")
			? contactHistory
			: [
					{ field: "joined" as const, before: undefined, after: "true", ...joined },
					...contactHistory,
				];
		const isAdmin = await userHasRole(ctx, caller._id, adminRoles);
		const editorIds = [
			...new Set(recorded.flatMap(({ changedBy }) => (changedBy ? [changedBy] : []))),
		];
		const editors = new Map(
			await Promise.all(editorIds.map(async (id) => [id, await ctx.db.get(id)] as const)),
		);

		const editorName = (field: MemberField, id: Id<"users"> | undefined) => {
			if (!id) return field === "joined" ? undefined : "Automatisk";
			const editor = editors.get(id);
			return editor ? `${editor.firstName} ${editor.lastName}` : "Slettet bruker";
		};

		const current: Partial<Record<MemberField, string>> = { ...contact };
		return [...recorded]
			.reverse()
			.map(({ field, before, after = current[field], changedBy, changedAt }) => {
				current[field] = before;
				return {
					field,
					before: before || undefined,
					after: after || undefined,
					changedBy: editorName(field, changedBy),
					changedAt,
				};
			})
			.filter(({ field }) => isAdmin || !ADMIN_FIELDS.includes(field))
			.sort((a, b) => b.changedAt - a.changedAt);
	},
});
