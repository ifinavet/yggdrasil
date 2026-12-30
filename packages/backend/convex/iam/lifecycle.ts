import { normalizeEmail } from "@workspace/shared/iam";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { assignAccessRole, getAssignedAccessRole } from "../auth/accessRights";
import type { MutationCtx } from "../functions";
import { claimContact } from "../users/organization/former";
import { findInternalByUser } from "../users/organization/helper";
import { appendContactChanges } from "../users/organization/history";
import { findAccountByEmail, findUserAccount } from "./accounts";
import { runJob } from "./jobs";
import { createUserLink, fillUserName } from "./names";

async function ensureInternalMember(
	ctx: MutationCtx,
	account: Doc<"memberAccounts">,
	userId: Id<"users">,
) {
	if ((await getAssignedAccessRole(ctx, userId)) === null)
		await assignAccessRole(ctx, userId, "internal", account.invitedBy);
	const existing = await findInternalByUser(ctx, userId);
	if (!existing) {
		const { contact, contactHistory } = await claimContact(ctx, account, userId);
		await ctx.db.insert("internals", {
			userId,
			groupId: account.groupId,
			contact,
			contactHistory: appendContactChanges(
				contactHistory,
				{},
				{ joined: "true" },
				account.invitedBy,
			),
		});
	}
}

export async function activate(
	ctx: MutationCtx,
	account: Doc<"memberAccounts">,
	userId: Id<"users">,
) {
	await ensureInternalMember(ctx, account, userId);
	await fillUserName(ctx.db, userId, account);
	await ctx.db.patch(account._id, {
		stage: "active",
		...createUserLink(userId),
		contact: undefined,
		contactHistory: undefined,
		updatedAt: Date.now(),
	});
	await ctx.scheduler.runAfter(0, internal.iam.actions.linkSlack, { accountId: account._id });
}

export async function activateOnSignIn(ctx: MutationCtx, user: Doc<"users">) {
	if (!user.email) return;
	const account = await findAccountByEmail(ctx, user.email);
	if (account?.stage !== "onboarding") return;
	await activate(ctx, account, user._id);
}

export async function startOffboarding(
	ctx: MutationCtx,
	internalMember: Doc<"internals">,
	user: Doc<"users"> | null,
) {
	const email = normalizeEmail(user?.email ?? "");
	const existing = await findUserAccount(ctx, internalMember.userId, email);
	const now = Date.now();

	if (existing) {
		await ctx.db.patch(existing._id, {
			stage: "offboarding",
			...createUserLink(internalMember.userId),
			lastError: undefined,
			updatedAt: now,
		});
		await runJob(ctx, "offboard", existing._id);
		return;
	}

	if (!email) return;
	const accountId = await ctx.db.insert("memberAccounts", {
		workspaceEmail: email,
		groupId: internalMember.groupId,
		stage: "offboarding",
		google: "pending",
		userId: internalMember.userId,
		updatedAt: now,
	});
	await runJob(ctx, "offboard", accountId);
}
