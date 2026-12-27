import { emailDomain, normalizeEmail } from "@workspace/shared/iam";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";
import type { Membership } from "../users/organization/membership";
import { workspaceDomain } from "./config";

const MAX_USERS_PER_EMAIL = 10;

export async function usersWithEmail(ctx: QueryCtx, emails: readonly string[]) {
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

export async function accountForEmail(ctx: QueryCtx, email: string) {
	const normalized = normalizeEmail(email);
	return (
		(await ctx.db
			.query("memberAccounts")
			.withIndex("by_workspaceEmail", (q) => q.eq("workspaceEmail", normalized))
			.first()) ??
		(await ctx.db
			.query("memberAccounts")
			.withIndex("by_uioEmail", (q) => q.eq("uioEmail", normalized))
			.first())
	);
}

export async function accountForUser(ctx: QueryCtx, userId: Id<"users">, email: string) {
	return (
		(await ctx.db
			.query("memberAccounts")
			.withIndex("by_userId", (q) => q.eq("userId", userId))
			.first()) ?? (email ? await accountForEmail(ctx, email) : null)
	);
}

export async function workspaceEmail(
	ctx: Parameters<typeof accountForUser>[0],
	user: Doc<"users">,
) {
	return (await accountForUser(ctx, user._id, user.email))?.workspaceEmail ?? user.email;
}

export function activeAccountFields(
	user: Doc<"users">,
	{
		groupId,
		group,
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
		firstName: user.firstName,
		lastName: user.lastName,
		groupId,
		group,
		stage: "active" as const,
		google:
			emailDomain(workspaceEmail) === workspaceDomain()
				? ("existing" as const)
				: ("not_applicable" as const),
		googleUserId: previous?.googleUserId,
		slackUserId: previous?.slackUserId,
		userId: user._id,
		updatedAt,
	};
}
