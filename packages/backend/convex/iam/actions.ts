"use node";

import { pretty, render } from "@react-email/render";
import WorkspaceWelcomeEmail from "@workspace/emails/workspace-welcome-email";
import { normalizeEmail } from "@workspace/shared/iam";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { type ActionCtx, internalAction } from "../functions";
import { NAVET_SENDER } from "../lib/emailAddress";
import { transactionalEmail } from "../lib/transactionalEmail";
import { formatFullName } from "../users/names";
import {
	getWorkspaceDomain,
	isDirectoryDisabled,
	isFakeDirectory,
	isWorkspaceEmail,
	readGoogleConfig,
	readSlackConfig,
	readSlackInviteLink,
} from "./config";
import { computeDrift, type DriftKind } from "./drift";
import { createGoogleClient, type GoogleUser } from "./google";
import { runJob } from "./jobs";
import { createSlackClient, type SlackMember } from "./slack";

function createTrackedGoogleClient(
	ctx: ActionCtx,
	config: Parameters<typeof createGoogleClient>[0],
) {
	return createGoogleClient(config, (message, startedAt) =>
		ctx.runMutation(internal.iam.internal.recordGoogleConnection, { message, startedAt }),
	);
}

const PASSWORD_ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PASSWORD_LENGTH = 16;

type Account = Doc<"memberAccounts"> &
	Pick<Doc<"users">, "firstName" | "lastName"> & { inviterEmail?: string };

export function generateTemporaryPassword() {
	return Array.from(
		crypto.getRandomValues(new Uint32Array(PASSWORD_LENGTH)),
		(value) => PASSWORD_ALPHABET[value % PASSWORD_ALPHABET.length],
	).join("");
}

class UnconfirmedGoogleAccount extends Error {
	constructor(readonly owner: string) {
		super("unconfirmed");
	}
}

function formatUnconfirmedMessage(account: Account, owner: string) {
	const holder = owner ? ` med navnet ${owner}` : "";
	return `${account.workspaceEmail} finnes allerede i Google Workspace${holder}. Bruk den bare hvis den tilhører ${formatFullName(account)}.`;
}

function describeError(error: unknown) {
	return error instanceof Error ? error.message : "Ukjent feil.";
}

function normalizeName(name: string) {
	return name
		.normalize("NFKD")
		.replaceAll(/\p{M}/gu, "")
		.toLowerCase()
		.replaceAll(/\s+/g, " ")
		.trim();
}

export function isSamePerson(existing: GoogleUser, account: Account) {
	return normalizeName(existing.name) === normalizeName(formatFullName(account));
}

async function loadAccount(
	ctx: ActionCtx,
	accountId: Id<"memberAccounts">,
): Promise<Account | null> {
	return await ctx.runQuery(internal.iam.internal.account, { accountId });
}

async function sendWelcome(ctx: ActionCtx, account: Account, password?: string) {
	if (!account.uioEmail) throw new Error("Mangler UiO-adresse å sende velkomstmeldingen til.");
	const html = await pretty(
		await render(
			WorkspaceWelcomeEmail({
				firstName: account.firstName,
				workspaceEmail: account.workspaceEmail,
				temporaryPassword: password,
				slackInviteLink: readSlackInviteLink(),
			}),
		),
	);
	if (isFakeDirectory()) {
		console.log(`Local welcome email to ${account.uioEmail}, ${html.length} characters`);
		return;
	}
	await transactionalEmail.sendEmail(ctx, {
		from: NAVET_SENDER,
		replyTo: account.inviterEmail ? [account.inviterEmail] : undefined,
		to: account.uioEmail,
		subject: "Velkommen til Navet",
		html,
	});
}

function getGoogleKey(account: Account) {
	return account.googleUserId ?? account.workspaceEmail;
}

async function rememberGoogleUser(
	ctx: ActionCtx,
	account: Account,
	user: GoogleUser,
	isReactivated?: true,
) {
	await ctx.runMutation(internal.iam.internal.recordGoogleUser, {
		accountId: account._id,
		googleUserId: user.id,
		workspaceEmail: user.email,
		reactivated: isReactivated,
	});
}

async function ensureGoogleAccount(ctx: ActionCtx, account: Account) {
	const config = readGoogleConfig();
	if (!config) throw new Error("Google Workspace er ikke koblet til ennå.");
	const google = createTrackedGoogleClient(ctx, config);
	const password = generateTemporaryPassword();
	const recoveryEmail = account.uioEmail;

	if (account.google === "created") {
		const updatedUser = await google.updateUser(getGoogleKey(account), {
			password,
			suspended: false,
			recoveryEmail,
		});
		if (!updatedUser)
			throw new Error("Kontoen vi opprettet finnes ikke lenger i Google Workspace.");
		await rememberGoogleUser(ctx, account, updatedUser);
		return { state: "created" as const, password };
	}

	const result = await google.createUser({
		email: account.workspaceEmail,
		firstName: account.firstName,
		lastName: account.lastName,
		password,
		recoveryEmail,
	});
	if (result !== "exists") {
		await rememberGoogleUser(ctx, account, result);
		await ctx.runMutation(internal.iam.internal.recordProvisioned, {
			accountId: account._id,
			google: "created",
			welcomeSent: false,
		});
		return { state: "created" as const, password };
	}

	const existing = await google.getUser(getGoogleKey(account));
	if (!existing)
		throw new Error(`Google sier at ${account.workspaceEmail} finnes, men fant den ikke.`);
	const isActiveSamePerson =
		existing.hasSignedIn && !existing.suspended && isSamePerson(existing, account);
	const isReactivating = account.googleConfirmed && existing.suspended;
	await rememberGoogleUser(ctx, account, existing, isReactivating ? true : undefined);
	if (isActiveSamePerson) return { state: "existing" as const, password: undefined };
	if (!account.googleConfirmed) throw new UnconfirmedGoogleAccount(existing.name);
	if (existing.hasSignedIn) {
		if (existing.suspended)
			await google.updateUser(existing.id, { suspended: false, recoveryEmail });
		return { state: "existing" as const, password: undefined };
	}
	await google.updateUser(existing.id, { password, suspended: false, recoveryEmail });
	return { state: "existing" as const, password };
}

export const provision = internalAction({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		if (isDirectoryDisabled()) return;
		const account = await loadAccount(ctx, accountId);
		if (!account || account.welcomeSentAt) return;
		if (account.stage !== "onboarding" && account.stage !== "active") return;
		try {
			const { state, password } = await ensureGoogleAccount(ctx, account);
			const current = await loadAccount(ctx, accountId);
			if (current?.stage === "cancelled" && (state === "created" || current.googleReactivated)) {
				await runJob(ctx, "offboard", accountId);
				return;
			}
			if (current?.welcomeSentAt) return;
			if (current?.stage !== "onboarding" && current?.stage !== "active") return;
			await sendWelcome(ctx, current, password);
			await ctx.runMutation(internal.iam.internal.recordProvisioned, {
				accountId,
				google: state,
				welcomeSent: true,
			});
		} catch (error) {
			const isUnconfirmed = error instanceof UnconfirmedGoogleAccount;
			await ctx.runMutation(internal.iam.internal.recordFailure, {
				accountId,
				message: isUnconfirmed
					? formatUnconfirmedMessage(account, error.owner)
					: describeError(error),
				googleOwner: isUnconfirmed ? error.owner : undefined,
			});
		}
	},
});

async function suspendGoogle(
	ctx: ActionCtx,
	account: Account,
): Promise<Doc<"memberAccounts">["google"]> {
	if (account.google === "suspended" || account.google === "not_applicable") return account.google;
	if (account.stage === "cancelled" && account.google !== "created" && !account.googleReactivated)
		return account.google;
	const config = readGoogleConfig();
	if (!config) return account.google;
	if (!isWorkspaceEmail(account.workspaceEmail, config.domain)) return "not_applicable";
	const suspendedUser = await createTrackedGoogleClient(ctx, config).updateUser(
		getGoogleKey(account),
		{
			suspended: true,
		},
	);
	if (!suspendedUser) return "not_applicable";
	await rememberGoogleUser(ctx, account, suspendedUser);
	return "suspended";
}

async function findSlackUser(account: Account) {
	const config = readSlackConfig();
	if (!config) return null;
	const slack = createSlackClient(config);
	if (account.slackUserId) return account.slackUserId;
	if (!isWorkspaceEmail(account.workspaceEmail, getWorkspaceDomain())) return null;
	return slack.lookupByEmail(account.workspaceEmail);
}

export const offboard = internalAction({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		if (isDirectoryDisabled()) return;
		const account = await loadAccount(ctx, accountId);
		if (account?.stage !== "offboarding" && account?.stage !== "cancelled") return;
		const errors: string[] = [];

		let google = account.google;
		try {
			google = await suspendGoogle(ctx, account);
		} catch (error) {
			errors.push(describeError(error));
		}

		let slackUserId = account.slackUserId;
		try {
			if (readSlackConfig()) slackUserId = (await findSlackUser(account)) ?? undefined;
		} catch (error) {
			errors.push(describeError(error));
		}

		await ctx.runMutation(internal.iam.internal.recordOffboarded, {
			accountId,
			google,
			slackUserId,
			lastError: errors.length > 0 ? errors.join(" ") : undefined,
		});
	},
});

export const linkSlack = internalAction({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		if (isDirectoryDisabled()) return;
		const account = await loadAccount(ctx, accountId);
		if (!account || account.slackUserId) return;
		const slackUserId = await findSlackUser(account).catch(() => null);
		if (slackUserId) {
			await ctx.runMutation(internal.iam.internal.linkSlackUser, { accountId, slackUserId });
		}
	},
});

async function loadOptional<T>(load: (() => Promise<T>) | null) {
	if (!load) return null;
	try {
		return await load();
	} catch (error) {
		console.error("IAM reconcile could not read directory", describeError(error));
		return null;
	}
}

export const reconcile = internalAction({
	args: {},
	handler: async (ctx) => {
		if (isDirectoryDisabled()) return;
		const google = readGoogleConfig();
		const slack = readSlackConfig();
		if (!google && !slack) return;

		await ctx.runMutation(internal.iam.internal.ensureAccounts, {});
		const directory = await ctx.runQuery(internal.iam.internal.directory, {});
		const [googleUsers, slackMembers] = await Promise.all([
			loadOptional(google && (() => createTrackedGoogleClient(ctx, google).listUsers())),
			loadOptional(slack && (() => createSlackClient(slack).listMembers())),
		]);

		const reserved = new Set([
			...directory.positionEmails,
			...directory.ignoredEmails,
			...(google ? [google.adminEmail] : []),
		]);
		const googleLinks = matchGoogle(directory.googleCandidates, googleUsers);
		const drift = computeDrift(
			{
				memberEmails: new Set([
					...directory.internalEmails,
					...directory.accountEmails,
					...googleLinks.map((link) => link.workspaceEmail),
				]),
				internalWorkspaceEmails: new Set(
					directory.internalEmails.filter(
						(email) => isWorkspaceEmail(email, google?.domain ?? null) && !reserved.has(email),
					),
				),
				reservedEmails: reserved,
			},
			googleUsers,
			slackMembers,
		);

		const checkedKinds: DriftKind[] = [
			...(googleUsers ? (["google_without_member", "member_google_suspended"] as const) : []),
			...(slackMembers ? (["slack_without_member"] as const) : []),
		];
		const {
			slackLinks,
			slackDeactivated: deactivatedAccountIds,
			activeSlackAccountIds,
		} = matchSlack(directory.slackCandidates, slackMembers);
		await ctx.runMutation(internal.iam.internal.applyReconcile, {
			drift,
			googleLinks,
			slackLinks,
			slackDeactivated: deactivatedAccountIds,
			activeSlackAccountIds,
			checkedKinds,
		});
	},
});

type GoogleCandidate = Readonly<{
	accountId: Id<"memberAccounts">;
	workspaceEmail: string;
	googleUserId?: string;
}>;

export function matchGoogle(
	candidates: readonly GoogleCandidate[],
	users: readonly GoogleUser[] | null,
) {
	if (!users) return [];
	const googleUserById = new Map(users.map((user) => [user.id, user]));
	const googleUserByEmail = new Map(users.map((user) => [user.email, user]));
	return candidates.flatMap((candidate) => {
		const user = candidate.googleUserId
			? googleUserById.get(candidate.googleUserId)
			: googleUserByEmail.get(candidate.workspaceEmail);
		if (!user) return [];
		if (user.id === candidate.googleUserId && user.email === candidate.workspaceEmail) return [];
		return [{ accountId: candidate.accountId, googleUserId: user.id, workspaceEmail: user.email }];
	});
}

type SlackCandidate = Readonly<{
	accountId: Id<"memberAccounts">;
	stage: string;
	email: string;
	slackUserId?: string;
	isMarkedDeactivated?: boolean;
}>;

export function matchSlack(
	candidates: readonly SlackCandidate[],
	members: readonly SlackMember[] | null,
) {
	const slackLinks: { accountId: Id<"memberAccounts">; slackUserId: string }[] = [];
	const deactivatedAccountIds: Id<"memberAccounts">[] = [];
	const activeSlackAccountIds: Id<"memberAccounts">[] = [];
	if (!members)
		return { slackLinks, slackDeactivated: deactivatedAccountIds, activeSlackAccountIds };
	const slackMemberById = new Map(members.map((member) => [member.id, member]));
	const slackMemberByEmail = new Map(members.map((member) => [member.email, member]));
	for (const candidate of candidates) {
		const member = candidate.slackUserId
			? slackMemberById.get(candidate.slackUserId)
			: slackMemberByEmail.get(normalizeEmail(candidate.email));
		if (!member) continue;
		if (!candidate.slackUserId)
			slackLinks.push({ accountId: candidate.accountId, slackUserId: member.id });
		if (
			candidate.stage !== "offboarded" ||
			member.deactivated === (candidate.isMarkedDeactivated ?? false)
		)
			continue;
		(member.deactivated ? deactivatedAccountIds : activeSlackAccountIds).push(candidate.accountId);
	}
	return { slackLinks, slackDeactivated: deactivatedAccountIds, activeSlackAccountIds };
}
