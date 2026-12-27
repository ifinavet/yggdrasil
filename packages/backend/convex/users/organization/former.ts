import { formerMemberCutoff } from "@workspace/shared/organization";
import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { purge, withDeleted } from "../../deletions/database";
import { internalMutation, type MutationCtx, type QueryCtx, query } from "../../functions";
import { accountForUser, usersWithEmail } from "../../iam/accounts";
import { internalForUser } from "./helper";
import { groupName } from "./membership";

const MAX_LISTED = 200;
const PURGE_BATCH = 200;

export const list = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const removed = await withDeleted(ctx)
			.query("internals")
			.withIndex("by_deletedAt", (q) => q.gt("deletedAt", 0))
			.order("desc")
			.take(MAX_LISTED);
		const latest = new Map([...removed].reverse().map((row) => [row.userId, row]));

		const members = await Promise.all(
			[...latest.values()].reverse().map(async (row) => {
				const { _id, userId, deletedAt } = row;
				const [user, current] = await Promise.all([
					ctx.db.get(userId),
					internalForUser(ctx, userId),
				]);
				if (!user || user.deleted || current || deletedAt === undefined) return null;
				const account = await accountForUser(ctx, userId, user.email);
				return {
					_id,
					firstName: user.firstName,
					lastName: user.lastName,
					workspaceEmail: account?.workspaceEmail ?? user.email,
					uioEmail: account?.uioEmail,
					group: await groupName(ctx, row),
					removedAt: deletedAt,
				};
			}),
		);
		return members.filter((member) => member !== null);
	},
});

async function removedRows(ctx: QueryCtx, userIds: readonly Id<"users">[]) {
	const rows = await Promise.all(
		[...new Set(userIds)].map((userId) =>
			withDeleted(ctx)
				.query("internals")
				.withIndex("by_userId", (q) => q.eq("userId", userId))
				.collect(),
		),
	);
	return rows
		.flat()
		.filter(({ deletedAt }) => deletedAt !== undefined)
		.sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0));
}

async function onboardingUserIds(ctx: QueryCtx, account: Doc<"memberAccounts">) {
	const emails = [account.workspaceEmail, account.uioEmail].filter((email) => email !== undefined);
	return (await usersWithEmail(ctx, emails)).map(({ _id }) => _id);
}

function latestContact(
	account: Doc<"memberAccounts">,
	removed: readonly Doc<"internals">[],
): Pick<Doc<"internals">, "contact" | "contactHistory"> {
	const source = account.contact ? account : (removed.find(({ contact }) => contact) ?? removed[0]);
	return { contact: source?.contact, contactHistory: source?.contactHistory };
}

export async function onboardingContact(ctx: QueryCtx, account: Doc<"memberAccounts">) {
	if (account.contact) return latestContact(account, []);
	return latestContact(account, await removedRows(ctx, await onboardingUserIds(ctx, account)));
}

export async function claimContact(
	ctx: MutationCtx,
	account: Doc<"memberAccounts">,
	userId: Id<"users">,
) {
	const removed = await removedRows(ctx, [userId, ...(await onboardingUserIds(ctx, account))]);
	await Promise.all(removed.map((row) => purge(ctx, row._id)));
	return latestContact(account, removed);
}

export const purgeExpired = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const expired = await withDeleted(ctx)
			.query("internals")
			.withIndex("by_deletedAt", (q) =>
				q.gt("deletedAt", 0).lt("deletedAt", formerMemberCutoff(Date.now())),
			)
			.take(PURGE_BATCH);
		await Promise.all(expired.map((row) => purge(ctx, row._id)));
		return null;
	},
});
