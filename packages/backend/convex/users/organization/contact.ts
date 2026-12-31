import { CONTACT_FIELDS, contactSchemas } from "@workspace/shared/organization/contact";
import type { MemberField } from "@workspace/shared/organization/history";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, hasUserRole, internalRoles, requireRole } from "../../auth/accessRights";
import { mutation, type QueryCtx, query } from "../../functions";
import { buildLiteralUnion, parseOrThrow } from "../../lib/validators";
import { formatFullName } from "../names";
import { loadOnboardingContact } from "./former";
import { findCallerInternal } from "./helper";
import { appendContactChanges } from "./history";

const ADMIN_FIELDS = new Set<MemberField>(["termEndsOn", "role", "semesterPlanAccess"]);
const memberIds = v.union(v.id("internals"), v.id("memberAccounts"));

async function findJoinedChange(ctx: QueryCtx, { userId, _creationTime }: Doc<"internals">) {
	const account = await ctx.db
		.query("memberAccounts")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
	return { changedBy: account?.invitedBy, changedAt: _creationTime };
}

async function requireEditableContact(
	ctx: QueryCtx,
	memberId: Id<"internals"> | Id<"memberAccounts">,
) {
	const caller = await requireRole(ctx, internalRoles);
	const callerInternal = await findCallerInternal(ctx, caller._id);
	if (callerInternal?._id !== memberId) await requireRole(ctx, adminRoles);

	const internalId = ctx.db.normalizeId("internals", memberId);
	const internalMember = internalId && (await ctx.db.get(internalId));
	if (internalMember) {
		return { caller, member: internalMember, joined: await findJoinedChange(ctx, internalMember) };
	}

	const accountId = ctx.db.normalizeId("memberAccounts", memberId);
	const account = accountId && (await ctx.db.get(accountId));
	if (account?.stage !== "onboarding") throw new ConvexError("Fant ikke det interne medlemmet.");
	return {
		caller,
		member: await loadOnboardingContact(ctx, account),
		joined: { changedBy: account.invitedBy, changedAt: account._creationTime },
	};
}

export const save = mutation({
	args: { memberId: memberIds, field: buildLiteralUnion(CONTACT_FIELDS), value: v.string() },
	returns: v.null(),
	handler: async (ctx, { memberId, field, value }) => {
		const { caller, member } = await requireEditableContact(ctx, memberId);
		const { contact = {}, contactHistory } = member;
		const previousValue = contact[field];
		const nextValue = value.trim()
			? parseOrThrow(contactSchemas[field], value, "Ugyldig verdi.")
			: undefined;
		if (previousValue !== nextValue) {
			await ctx.db.patch(memberId, {
				contact: { ...contact, [field]: nextValue },
				contactHistory: appendContactChanges(
					contactHistory,
					{ [field]: previousValue },
					{ [field]: nextValue },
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
		const { caller, member, joined } = await requireEditableContact(ctx, memberId);
		const { contact = {}, contactHistory = [] } = member;
		const recorded = contactHistory.some(({ field }) => field === "joined")
			? contactHistory
			: [
					{ field: "joined" as const, before: undefined, after: "true", ...joined },
					...contactHistory,
				];
		const isAdmin = await hasUserRole(ctx, caller._id, adminRoles);
		const editorIds = [
			...new Set(recorded.flatMap(({ changedBy }) => (changedBy ? [changedBy] : []))),
		];
		const editors = new Map(
			await Promise.all(editorIds.map(async (id) => [id, await ctx.db.get(id)] as const)),
		);

		const formatEditorName = (field: MemberField, id: Id<"users"> | undefined) => {
			if (!id) return field === "joined" ? undefined : "Automatisk";
			const editor = editors.get(id);
			return editor ? formatFullName(editor) : "Slettet bruker";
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
					changedBy: formatEditorName(field, changedBy),
					changedAt,
				};
			})
			.filter(({ field }) => isAdmin || !ADMIN_FIELDS.has(field))
			.sort((a, b) => b.changedAt - a.changedAt);
	},
});
