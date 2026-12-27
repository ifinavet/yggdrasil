import { normalizeEmail } from "@workspace/shared/iam";
import { NO_POSITION } from "@workspace/shared/organization/position";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { assignAccessRole, getAssignedAccessRole } from "../auth/accessRights";
import type { MutationCtx } from "../functions";
import { claimContact } from "../users/organization/former";
import { internalForUser } from "../users/organization/helper";
import { withChanges } from "../users/organization/history";
import { accountForEmail, accountForUser } from "./accounts";
import { runJob } from "./jobs";
import { fillUserName, linkedTo } from "./names";

async function makeInternal(ctx: MutationCtx, account: Doc<"memberAccounts">, userId: Id<"users">) {
	if ((await getAssignedAccessRole(ctx, userId)) === null)
		await assignAccessRole(ctx, userId, "internal", account.invitedBy);
	const existing = await internalForUser(ctx, userId);
	if (!existing) {
		const { contact, contactHistory } = await claimContact(ctx, account, userId);
		await ctx.db.insert("internals", {
			userId,
			groupId: account.groupId,
			group: account.group,
			position: NO_POSITION,
			contact,
			contactHistory: withChanges(contactHistory, {}, { joined: "true" }, account.invitedBy),
		});
	}
}

export async function activate(
	ctx: MutationCtx,
	account: Doc<"memberAccounts">,
	userId: Id<"users">,
) {
	await makeInternal(ctx, account, userId);
	await fillUserName(ctx.db, userId, account);
	await ctx.db.patch(account._id, {
		stage: "active",
		...linkedTo(userId),
		contact: undefined,
		contactHistory: undefined,
		updatedAt: Date.now(),
	});
	await ctx.scheduler.runAfter(0, internal.iam.actions.linkSlack, { accountId: account._id });
}

export async function activateOnSignIn(ctx: MutationCtx, user: Doc<"users">) {
	if (!user.email) return;
	const account = await accountForEmail(ctx, user.email);
	if (account?.stage !== "onboarding") return;
	await activate(ctx, account, user._id);
}

export async function startOffboarding(
	ctx: MutationCtx,
	internalMember: Doc<"internals">,
	user: Doc<"users"> | null,
) {
	const email = normalizeEmail(user?.email ?? "");
	const existing = await accountForUser(ctx, internalMember.userId, email);
	const now = Date.now();

	if (existing) {
		await ctx.db.patch(existing._id, {
			stage: "offboarding",
			...linkedTo(internalMember.userId),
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
		group: internalMember.group,
		stage: "offboarding",
		google: "pending",
		userId: internalMember.userId,
		updatedAt: now,
	});
	await runJob(ctx, "offboard", accountId);
}
