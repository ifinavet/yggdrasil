import { getEmailDomain, normalizeEmail } from "@workspace/shared/iam";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";
import type { Membership } from "../users/organization/membership";
import { getWorkspaceDomain } from "./config";

const MAX_USERS_PER_EMAIL = 10;

export async function findUsersByEmail(ctx: QueryCtx, emails: readonly string[]) {
	const users = await Promise.all(
		emails.map((email) =>
			ctx.db
				.query("users")
				.withIndex("by_email", (q) => q.eq("email", normalizeEmail(email)))
				.take(MAX_USERS_PER_EMAIL),
		),
	);
	return users.flat();
}

export async function findAccountByEmail(ctx: QueryCtx, email: string) {
	const normalizedEmail = normalizeEmail(email);
	return (
		(await ctx.db
			.query("memberAccounts")
			.withIndex("by_workspaceEmail", (q) => q.eq("workspaceEmail", normalizedEmail))
			.first()) ??
		(await ctx.db
			.query("memberAccounts")
			.withIndex("by_uioEmail", (q) => q.eq("uioEmail", normalizedEmail))
			.first())
	);
}

export async function findUserAccount(ctx: QueryCtx, userId: Id<"users">, email: string) {
	return (
		(await ctx.db
			.query("memberAccounts")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.first()) ?? (email ? await findAccountByEmail(ctx, email) : null)
	);
}

export const getActiveSlackUserId = (
	user: Pick<Doc<"users">, "deleted">,
	account: Doc<"memberAccounts"> | null,
) =>
	!user.deleted && account?.stage === "active" && !account.slackDeactivatedAt
		? account.slackUserId
		: undefined;

export async function findSlackUserId(ctx: QueryCtx, userId: Id<"users">) {
	const user = await ctx.db.get(userId);
	return user
		? getActiveSlackUserId(user, await findUserAccount(ctx, userId, user.email))
		: undefined;
}

export async function findWorkspaceEmail(
	ctx: Parameters<typeof findUserAccount>[0],
	user: Doc<"users">,
) {
	return (await findUserAccount(ctx, user._id, user.email))?.workspaceEmail ?? user.email;
}

export async function findContactEmail(ctx: QueryCtx, userId: Id<"users">, email: string) {
	const account = await findUserAccount(ctx, userId, email);
	return account?.stage === "active" ? account.workspaceEmail : email;
}

export function buildActiveAccountFields(
	user: Doc<"users">,
	{
		groupId,
		uioEmail,
		previous,
		updatedAt,
	}: Readonly<{
		uioEmail: string | undefined;
		previous: Doc<"memberAccounts"> | null;
		updatedAt: number;
	}> &
		Membership,
) {
	const workspaceEmail = normalizeEmail(user.email);
	return {
		workspaceEmail,
		uioEmail,
		groupId,
		stage: "active" as const,
		google:
			getEmailDomain(workspaceEmail) === getWorkspaceDomain()
				? ("existing" as const)
				: ("not_applicable" as const),
		googleUserId: previous?.googleUserId,
		slackUserId: previous?.slackUserId,
		userId: user._id,
		updatedAt,
	};
}
