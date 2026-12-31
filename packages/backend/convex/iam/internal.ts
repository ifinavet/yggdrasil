import { normalizeEmail } from "@workspace/shared/iam";
import { v } from "convex/values";
import { finishAccountNotice } from "../admissions/notices";
import { internalMutation, internalQuery } from "../functions";
import { loadHeldPosition } from "../users/organization/heldPosition";
import { buildActiveAccountFields, findUserAccount } from "./accounts";
import { getWorkspaceDomain, isWorkspaceEmail } from "./config";
import { createUserLink, findAccountName } from "./names";
import { driftKinds, googleStates, isCurrentStage } from "./schema";

const MAX_DIRECTORY_ROWS = 2000;

export const account = internalQuery({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		const account = await ctx.db.get(accountId);
		if (!account) return null;
		const inviter = account.invitedBy ? await ctx.db.get(account.invitedBy) : null;
		return { ...account, ...(await findAccountName(ctx, account)), inviterEmail: inviter?.email };
	},
});

export const recordProvisioned = internalMutation({
	args: {
		accountId: v.id("memberAccounts"),
		google: googleStates,
		welcomeSent: v.boolean(),
	},
	handler: async (ctx, { accountId, google, welcomeSent }) => {
		const account = await ctx.db.get(accountId);
		if (welcomeSent && account?.stage !== "onboarding" && account?.stage !== "active") return;
		const now = Date.now();
		await ctx.db.patch(accountId, {
			google,
			lastError: undefined,
			updatedAt: now,
			...(welcomeSent && { welcomeSentAt: now }),
		});
		if (account?.pendingAdmissionNotice) await finishAccountNotice(ctx, accountId);
	},
});

export const recordOffboarded = internalMutation({
	args: {
		accountId: v.id("memberAccounts"),
		google: googleStates,
		slackUserId: v.optional(v.string()),
		lastError: v.optional(v.string()),
	},
	handler: async (ctx, { accountId, lastError, ...fields }) => {
		const account = await ctx.db.get(accountId);
		if (account?.stage !== "offboarding" && account?.stage !== "cancelled") return;
		await ctx.db.patch(accountId, {
			...fields,
			lastError,
			pendingAdmissionNotice: undefined,
			stage: account.stage === "offboarding" && !lastError ? "offboarded" : account.stage,
			updatedAt: Date.now(),
		});
	},
});

export const recordFailure = internalMutation({
	args: {
		accountId: v.id("memberAccounts"),
		message: v.string(),
		googleOwner: v.optional(v.string()),
	},
	handler: async (ctx, { accountId, message, googleOwner }) => {
		await ctx.db.patch(accountId, { lastError: message, googleOwner, updatedAt: Date.now() });
	},
});

export const recordGoogleUser = internalMutation({
	args: {
		accountId: v.id("memberAccounts"),
		googleUserId: v.string(),
		workspaceEmail: v.string(),
		reactivated: v.optional(v.literal(true)),
	},
	handler: async (ctx, { accountId, googleUserId, workspaceEmail, reactivated }) => {
		const account = await ctx.db.get(accountId);
		if (!account) return;
		const isUnchanged =
			account.googleUserId === googleUserId &&
			account.workspaceEmail === workspaceEmail &&
			(!reactivated || account.googleReactivated);
		if (isUnchanged) return;
		await ctx.db.patch(accountId, {
			googleUserId,
			workspaceEmail,
			updatedAt: Date.now(),
			...(reactivated && { googleReactivated: true }),
		});
	},
});

export const linkSlackUser = internalMutation({
	args: { accountId: v.id("memberAccounts"), slackUserId: v.string() },
	handler: async (ctx, { accountId, slackUserId }) => {
		await ctx.db.patch(accountId, { slackUserId, updatedAt: Date.now() });
	},
});

export const ensureAccounts = internalMutation({
	args: {},
	handler: async (ctx) => {
		const internals = await ctx.db.query("internals").take(MAX_DIRECTORY_ROWS);
		let created = 0;
		for (const member of internals) {
			const user = await ctx.db.get(member.userId);
			if (!user?.email) continue;
			const userAccount = await findUserAccount(ctx, user._id, user.email);
			if (userAccount && isCurrentStage(userAccount.stage)) {
				if (userAccount.userId !== user._id)
					await ctx.db.patch(userAccount._id, createUserLink(user._id));
				continue;
			}
			const fields = buildActiveAccountFields(user, {
				groupId: member.groupId,
				uioEmail: userAccount?.uioEmail,
				previous: userAccount,
				updatedAt: Date.now(),
			});
			if (userAccount) await ctx.db.replace(userAccount._id, fields);
			else await ctx.db.insert("memberAccounts", fields);
			created++;
		}
		return created;
	},
});

export const directory = internalQuery({
	args: {},
	handler: async (ctx) => {
		const internals = await ctx.db.query("internals").take(MAX_DIRECTORY_ROWS);
		const [users, heldPositions, positions] = await Promise.all([
			Promise.all(internals.map((member) => ctx.db.get(member.userId))),
			Promise.all(internals.map((member) => loadHeldPosition(ctx, member))),
			ctx.db.query("boardPositions").take(MAX_DIRECTORY_ROWS),
		]);
		const accounts = await ctx.db.query("memberAccounts").take(MAX_DIRECTORY_ROWS);
		const driftIgnores = await ctx.db.query("accessDriftIgnores").take(MAX_DIRECTORY_ROWS);

		const internalEmails = users.flatMap((user) =>
			user?.email ? [normalizeEmail(user.email)] : [],
		);
		const currentAccounts = accounts.filter((a) => isCurrentStage(a.stage));
		return {
			internalEmails,
			accountEmails: currentAccounts.flatMap((a) => [
				a.workspaceEmail,
				...(a.uioEmail ? [a.uioEmail] : []),
			]),
			positionEmails: [...heldPositions, ...positions].flatMap(({ email }) =>
				email ? [normalizeEmail(email)] : [],
			),
			ignoredEmails: driftIgnores.map((row) => row.email),
			googleCandidates: accounts
				.filter((a) => a.stage !== "cancelled" && a.google !== "not_applicable")
				.map((a) => ({
					accountId: a._id,
					workspaceEmail: a.workspaceEmail,
					googleUserId: a.googleUserId,
				})),
			slackCandidates: accounts
				.filter((a) => a.stage === "active" || a.stage === "offboarded")
				.filter((a) => a.stage === "offboarded" || !a.slackUserId)
				.filter((a) => a.slackUserId || isWorkspaceEmail(a.workspaceEmail, getWorkspaceDomain()))
				.map((a) => ({
					accountId: a._id,
					stage: a.stage,
					email: a.workspaceEmail,
					slackUserId: a.slackUserId,
					isMarkedDeactivated: a.slackDeactivatedAt !== undefined,
				})),
		};
	},
});

export const applyReconcile = internalMutation({
	args: {
		drift: v.array(v.object({ kind: driftKinds, email: v.string(), name: v.optional(v.string()) })),
		googleLinks: v.array(
			v.object({
				accountId: v.id("memberAccounts"),
				googleUserId: v.string(),
				workspaceEmail: v.string(),
			}),
		),
		slackLinks: v.array(v.object({ accountId: v.id("memberAccounts"), slackUserId: v.string() })),
		slackDeactivated: v.array(v.id("memberAccounts")),
		activeSlackAccountIds: v.array(v.id("memberAccounts")),
		checkedKinds: v.array(driftKinds),
	},
	handler: async (
		ctx,
		{ drift, googleLinks, slackLinks, slackDeactivated, activeSlackAccountIds, checkedKinds },
	) => {
		const now = Date.now();
		const driftRows = await ctx.db.query("accessDrift").take(MAX_DIRECTORY_ROWS);
		await Promise.all(
			driftRows
				.filter((row) => checkedKinds.includes(row.kind))
				.map((row) => ctx.db.delete(row._id)),
		);
		await Promise.all(
			drift.map((row) => ctx.db.insert("accessDrift", { ...row, detectedAt: now })),
		);
		await Promise.all(
			googleLinks.map(({ accountId, ...fields }) =>
				ctx.db.patch(accountId, { ...fields, updatedAt: now }),
			),
		);
		await Promise.all(
			slackLinks.map(({ accountId, slackUserId }) =>
				ctx.db.patch(accountId, { slackUserId, updatedAt: now }),
			),
		);
		await Promise.all(
			slackDeactivated.map((accountId) =>
				ctx.db.patch(accountId, { slackDeactivatedAt: now, updatedAt: now }),
			),
		);
		await Promise.all(
			activeSlackAccountIds.map((accountId) =>
				ctx.db.patch(accountId, { slackDeactivatedAt: undefined, updatedAt: now }),
			),
		);
	},
});

export const recordGoogleConnection = internalMutation({
	args: { message: v.optional(v.string()), startedAt: v.number() },
	handler: async (ctx, { message, startedAt }) => {
		const connection = await ctx.db.query("iamGoogleConnection").unique();
		if (connection && connection.checkedAt > startedAt) return;
		const fields = { message, checkedAt: startedAt };
		if (connection) await ctx.db.patch(connection._id, fields);
		else await ctx.db.insert("iamGoogleConnection", fields);
	},
});
