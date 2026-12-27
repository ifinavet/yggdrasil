import { CONTACT_FIELDS, contactSchemas } from "@workspace/shared/organization/contact";
import { ConvexError, v } from "convex/values";
import type { Id } from "../../_generated/dataModel";
import { adminRoles, internalRoles, requireRole } from "../../auth/accessRights";
import { mutation, type QueryCtx, query } from "../../functions";
import { literalUnion, parseOrThrow } from "../../lib/validators";
import { onboardingContact } from "./former";
import { internalForCaller } from "./helper";

const MAX_CHANGES = 50;
const memberIds = v.union(v.id("internals"), v.id("memberAccounts"));

async function editableContact(ctx: QueryCtx, memberId: Id<"internals"> | Id<"memberAccounts">) {
	const caller = await requireRole(ctx, internalRoles);
	const own = await internalForCaller(ctx, caller._id);
	if (own?._id !== memberId) await requireRole(ctx, adminRoles);

	const internalId = ctx.db.normalizeId("internals", memberId);
	const internalMember = internalId && (await ctx.db.get(internalId));
	if (internalMember) return { caller, member: internalMember };

	const accountId = ctx.db.normalizeId("memberAccounts", memberId);
	const account = accountId && (await ctx.db.get(accountId));
	if (account?.stage !== "onboarding") throw new ConvexError("Fant ikke det interne medlemmet.");
	return { caller, member: await onboardingContact(ctx, account) };
}

export const save = mutation({
	args: { memberId: memberIds, field: literalUnion(CONTACT_FIELDS), value: v.string() },
	returns: v.null(),
	handler: async (ctx, { memberId, field, value }) => {
		const { caller, member } = await editableContact(ctx, memberId);
		const { contact = {}, contactHistory = [] } = member;
		const before = contact[field];
		const after = value.trim()
			? parseOrThrow(contactSchemas[field], value, "Ugyldig verdi.")
			: undefined;
		if (before === after) return null;

		const change = { field, before, changedBy: caller._id, changedAt: Date.now() };
		await ctx.db.patch(memberId, {
			contact: { ...contact, [field]: after },
			contactHistory: [...contactHistory, change].slice(-MAX_CHANGES),
		});
		return null;
	},
});

export const history = query({
	args: { memberId: memberIds },
	handler: async (ctx, { memberId }) => {
		const { member } = await editableContact(ctx, memberId);
		const { contact = {}, contactHistory = [] } = member;
		const editorIds = [...new Set(contactHistory.map(({ changedBy }) => changedBy))];
		const editors = new Map(
			await Promise.all(editorIds.map(async (id) => [id, await ctx.db.get(id)] as const)),
		);

		const current = { ...contact };
		return [...contactHistory].reverse().map(({ field, before, changedBy, changedAt }) => {
			const editor = editors.get(changedBy);
			const after = current[field];
			current[field] = before;
			return {
				field,
				before,
				after,
				changedBy: editor ? `${editor.firstName} ${editor.lastName}` : "Slettet bruker",
				changedAt,
			};
		});
	},
});
