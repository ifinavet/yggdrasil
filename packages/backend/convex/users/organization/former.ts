import { getFormerMemberCutoff } from "@workspace/shared/organization";
import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { purge, withDeleted } from "../../deletions/database";
import { internalMutation, type MutationCtx, type QueryCtx, query } from "../../functions";
import { findUserAccount, findUsersByEmail } from "../../iam/accounts";
import { findInternalByUser } from "./helper";
import { findGroupName } from "./membership";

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
					findInternalByUser(ctx, userId),
				]);
				if (!user || user.deleted || current || deletedAt === undefined) return null;
				const account = await findUserAccount(ctx, userId, user.email);
				return {
					_id,
					firstName: user.firstName,
					lastName: user.lastName,
					workspaceEmail: account?.workspaceEmail ?? user.email,
					uioEmail: account?.uioEmail,
					group: await findGroupName(ctx, row),
					removedAt: deletedAt,
				};
			}),
		);
		return members.filter((member) => member !== null);
	},
});

async function findRemovedInternals(ctx: QueryCtx, userIds: readonly Id<"users">[]) {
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

async function findOnboardingUserIds(ctx: QueryCtx, account: Doc<"memberAccounts">) {
	const emails = [account.workspaceEmail, account.uioEmail].filter((email) => email !== undefined);
	return (await findUsersByEmail(ctx, emails)).map(({ _id }) => _id);
}

function pickLatestContact(
	account: Doc<"memberAccounts">,
	removed: readonly Doc<"internals">[],
): Pick<Doc<"internals">, "contact" | "contactHistory"> {
	const source = account.contact ? account : (removed.find(({ contact }) => contact) ?? removed[0]);
	return { contact: source?.contact, contactHistory: source?.contactHistory };
}

export async function loadOnboardingContact(ctx: QueryCtx, account: Doc<"memberAccounts">) {
	if (account.contact) return pickLatestContact(account, []);
	return pickLatestContact(
		account,
		await findRemovedInternals(ctx, await findOnboardingUserIds(ctx, account)),
	);
}

export async function claimContact(
	ctx: MutationCtx,
	account: Doc<"memberAccounts">,
	userId: Id<"users">,
) {
	const removed = await findRemovedInternals(ctx, [
		userId,
		...(await findOnboardingUserIds(ctx, account)),
	]);
	await Promise.all(removed.map((row) => purge(ctx, row._id)));
	return pickLatestContact(account, removed);
}

export const purgeExpiredMembers = internalMutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		const expired = await withDeleted(ctx)
			.query("internals")
			.withIndex("by_deletedAt", (q) =>
				q.gt("deletedAt", 0).lt("deletedAt", getFormerMemberCutoff(Date.now())),
			)
			.take(PURGE_BATCH);
		await Promise.all(expired.map((row) => purge(ctx, row._id)));
		return null;
	},
});

export { purgeExpiredMembers as purgeExpired };
