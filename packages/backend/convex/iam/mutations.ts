import { buildOnboardingSchema, normalizeEmail, uioEmailSchema } from "@workspace/shared/iam";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	adminRoles,
	hasUserRole,
	requireRightToManageRole,
	requireRole,
} from "../auth/accessRights";
import { type MutationCtx, mutation } from "../functions";
import { parseOrThrow } from "../lib/validators";
import { formatFullName } from "../users/names";
import { findInternalByUser } from "../users/organization/helper";
import { recordChange } from "../users/organization/history";
import { requireGroupByName } from "../users/organization/membership";
import {
	buildActiveAccountFields,
	findAccountByEmail,
	findUserAccount,
	findUsersByEmail,
} from "./accounts";
import { getWorkspaceDomain } from "./config";
import { runJob } from "./jobs";
import { activate } from "./lifecycle";
import { createUserLink, findAccountName } from "./names";
import { isCurrentStage } from "./schema";

async function requireAccount(ctx: MutationCtx, accountId: Doc<"memberAccounts">["_id"]) {
	const account = await ctx.db.get(accountId);
	if (!account) throw new ConvexError("Fant ikke kontoen.");
	return account;
}

function isProvisioning(account: Doc<"memberAccounts">) {
	return (account.stage === "onboarding" || account.stage === "active") && !account.welcomeSentAt;
}

async function refuseDuplicates(ctx: MutationCtx, emails: readonly string[]) {
	const accounts = await Promise.all(emails.map((email) => findAccountByEmail(ctx, email)));
	const currentAccount = accounts.find((account) => account && isCurrentStage(account.stage));
	if (currentAccount?.stage === "offboarding") {
		const { firstName } = await findAccountName(ctx, currentAccount);
		throw new ConvexError(`${firstName} blir fjernet akkurat nå. Prøv igjen om litt.`);
	}
	if (currentAccount)
		throw new ConvexError(`${currentAccount.workspaceEmail} er allerede lagt til.`);

	for (const user of await findUsersByEmail(ctx, emails)) {
		const internalMember = await findInternalByUser(ctx, user._id);
		if (internalMember) throw new ConvexError(`${user.email} er allerede internt medlem.`);
	}

	const [workspaceAccount, uioAccount] = accounts;
	if (workspaceAccount && uioAccount && workspaceAccount._id !== uioAccount._id) {
		throw new ConvexError(
			`${workspaceAccount.workspaceEmail} og ${uioAccount.uioEmail} hører til to forskjellige tidligere medlemmer. Sjekk adressene.`,
		);
	}
	return workspaceAccount ?? uioAccount ?? null;
}

async function startOnboardingForCaller(
	ctx: MutationCtx,
	caller: Doc<"users">,
	input: {
		firstName: string;
		lastName: string;
		uioEmail: string;
		workspaceEmail: string;
		group: string;
	},
) {
	const { group, ...details } = input;
	const membership = await requireGroupByName(ctx, group);
	const emails = [input.workspaceEmail, input.uioEmail];
	const previous = await refuseDuplicates(ctx, emails);
	const [existingUser] = await findUsersByEmail(ctx, emails);
	if (existingUser) await requireRightToManageRole(ctx, existingUser._id);
	const isSameAddress = previous?.workspaceEmail === input.workspaceEmail;
	const fields = {
		...details,
		...membership,
		...(isSameAddress && {
			googleUserId: previous.googleUserId,
			slackUserId: previous.slackUserId,
		}),
		stage: "onboarding" as const,
		google: "pending" as const,
		invitedBy: caller._id,
		updatedAt: Date.now(),
	};
	if (previous) await ctx.db.replace(previous._id, fields);
	const accountId = previous?._id ?? (await ctx.db.insert("memberAccounts", fields));
	const account = await requireAccount(ctx, accountId);
	if (existingUser) await activate(ctx, account, existingUser._id);
	await runJob(ctx, "provision", accountId);
	return { accountId, activated: existingUser !== undefined };
}

export async function validateAdmissionOffer(
	ctx: MutationCtx,
	userId: Doc<"users">["_id"],
	groupId: Doc<"internalGroups">["_id"] | undefined,
	workspaceEmail: string,
	approvedBy: Doc<"users">["_id"],
) {
	const user = await ctx.db.get(userId);
	if (!user?.email) throw new ConvexError("Søkerens e-postadresse mangler.");
	const group = groupId ? await ctx.db.get(groupId) : undefined;
	if (groupId && !group) throw new ConvexError("Den valgte arbeidsgruppen finnes ikke lenger.");
	const schema = buildOnboardingSchema(getWorkspaceDomain());
	const details = parseOrThrow(
		schema.extend({ group: schema.shape.group.optional() }),
		{
			firstName: user.firstName,
			lastName: user.lastName,
			uioEmail: normalizeEmail(user.email),
			workspaceEmail,
			group: group?.name,
		},
		"Ugyldig tilbud.",
	);
	if (!(await hasUserRole(ctx, approvedBy, adminRoles)))
		throw new ConvexError("Administratorgodkjenningen er ikke lenger gyldig.");
	const emails = [details.workspaceEmail, details.uioEmail];
	const previous = await refuseDuplicates(ctx, emails);
	const users = await findUsersByEmail(ctx, emails);
	if (
		users.some((user) => user._id !== userId) ||
		(previous?.userId && previous.userId !== userId) ||
		(previous?.uioEmail && previous.uioEmail !== details.uioEmail)
	)
		throw new ConvexError("Adressen tilhører en annen bruker. Velg en annen Navet-adresse.");
	return details;
}

export async function startAcceptedAdmissionOnboarding(
	ctx: MutationCtx,
	applicationId: Doc<"admissionApplications">["_id"],
) {
	const application = await ctx.db.get(applicationId);
	if (
		application?.decision !== "accepted" ||
		application.offerStatus !== "accepted" ||
		!application.reviewedWorkspaceEmail ||
		!application.decisionBy
	) {
		throw new ConvexError("Tilbudet er ikke godkjent av søkeren.");
	}
	if (application.onboardingStartedAt) return null;
	const approvingAdmin = await ctx.db.get(application.decisionBy);
	if (!approvingAdmin) throw new ConvexError("Fant ikke administratoren som godkjente opptaket.");
	const details = await validateAdmissionOffer(
		ctx,
		application.userId,
		application.reviewedGroupId,
		application.reviewedWorkspaceEmail,
		application.decisionBy,
	);
	const result = await startOnboardingForCaller(ctx, approvingAdmin, {
		...details,
		group: details.group ?? "",
	});
	await ctx.db.patch(applicationId, { onboardingStartedAt: Date.now() });
	return result;
}

export const startOnboarding = mutation({
	args: {
		firstName: v.string(),
		lastName: v.string(),
		uioEmail: v.string(),
		workspaceEmail: v.string(),
		group: v.string(),
	},
	handler: async (ctx, args) => {
		const caller = await requireRole(ctx, adminRoles);
		const input = parseOrThrow(
			buildOnboardingSchema(getWorkspaceDomain()),
			args,
			"Ugyldig skjema.",
		);
		return startOnboardingForCaller(ctx, caller, input);
	},
});

export const addUioEmail = mutation({
	args: { internalId: v.id("internals"), uioEmail: v.string() },
	handler: async (ctx, args) => {
		const caller = await requireRole(ctx, adminRoles);
		const uioEmail = parseOrThrow(uioEmailSchema, args.uioEmail, "Ugyldig adresse.");

		const internalMember = await ctx.db.get(args.internalId);
		if (!internalMember) throw new ConvexError("Fant ikke det interne medlemmet.");
		const user = await ctx.db.get(internalMember.userId);
		if (!user?.email) throw new ConvexError("Medlemmet har ingen e-postadresse i Bifrost.");

		const userAccount = await findUserAccount(ctx, user._id, user.email);
		const emailAccount = await findAccountByEmail(ctx, uioEmail);
		if (emailAccount && emailAccount._id !== userAccount?._id && isCurrentStage(emailAccount.stage))
			throw new ConvexError(
				`${uioEmail} hører allerede til ${formatFullName(await findAccountName(ctx, emailAccount))}.`,
			);
		for (const emailUser of await findUsersByEmail(ctx, [uioEmail])) {
			const otherInternal = await findInternalByUser(ctx, emailUser._id);
			if (otherInternal) throw new ConvexError(`${uioEmail} er allerede internt medlem.`);
		}

		const updatedAt = Date.now();
		if (emailAccount && emailAccount._id !== userAccount?._id)
			await ctx.db.patch(emailAccount._id, { uioEmail: undefined, updatedAt });
		await recordChange(
			ctx,
			user._id,
			{ uioEmail: userAccount?.uioEmail },
			{ uioEmail },
			caller._id,
		);

		if (userAccount && isCurrentStage(userAccount.stage)) {
			await ctx.db.patch(userAccount._id, { uioEmail, ...createUserLink(user._id), updatedAt });
			await ctx.scheduler.runAfter(0, internal.iam.actions.linkSlack, {
				accountId: userAccount._id,
			});
			return;
		}
		const fields = buildActiveAccountFields(user, {
			groupId: internalMember.groupId,
			uioEmail,
			previous: userAccount,
			updatedAt,
		});
		if (userAccount) await ctx.db.replace(userAccount._id, fields);
		const accountId = userAccount?._id ?? (await ctx.db.insert("memberAccounts", fields));
		await ctx.scheduler.runAfter(0, internal.iam.actions.linkSlack, { accountId });
	},
});

export const retry = mutation({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		await requireRole(ctx, adminRoles);
		const account = await requireAccount(ctx, accountId);
		const isProvisionPending = isProvisioning(account);
		const isOffboardPending = account.stage === "offboarding" || account.stage === "cancelled";
		if (!isProvisionPending && !isOffboardPending)
			throw new ConvexError("Det er ingenting å prøve på nytt.");
		if (!account.lastError) throw new ConvexError("Dette kjører allerede. Vent litt.");

		await ctx.db.patch(accountId, { lastError: undefined, updatedAt: Date.now() });
		await runJob(ctx, isProvisionPending ? "provision" : "offboard", accountId);
	},
});

export const confirmGoogleAccount = mutation({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		await requireRole(ctx, adminRoles);
		const account = await requireAccount(ctx, accountId);
		if (!isProvisioning(account) || account.googleOwner === undefined) {
			throw new ConvexError("Det er ingen eksisterende Google-konto å bekrefte.");
		}
		await ctx.db.patch(accountId, {
			googleConfirmed: true,
			googleOwner: undefined,
			lastError: undefined,
			updatedAt: Date.now(),
		});
		await runJob(ctx, "provision", accountId);
	},
});

export const cancelOnboarding = mutation({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		await requireRole(ctx, adminRoles);
		const account = await requireAccount(ctx, accountId);
		if (account.stage !== "onboarding") {
			throw new ConvexError(
				"Personen har allerede logget inn. Fjern dem fra listen over interne i stedet.",
			);
		}
		await ctx.db.patch(accountId, {
			stage: "cancelled",
			contact: undefined,
			contactHistory: undefined,
			lastError: undefined,
			updatedAt: Date.now(),
		});
		if (account.google === "created" || account.googleReactivated) {
			await runJob(ctx, "offboard", accountId);
		}
	},
});

export const markSlackDeactivated = mutation({
	args: { accountId: v.id("memberAccounts") },
	handler: async (ctx, { accountId }) => {
		await requireRole(ctx, adminRoles);
		const account = await requireAccount(ctx, accountId);
		if (account.stage !== "offboarding" && account.stage !== "offboarded") {
			throw new ConvexError("Personen er ikke under fjerning.");
		}
		await ctx.db.patch(accountId, { slackDeactivatedAt: Date.now(), updatedAt: Date.now() });
	},
});

export const requestReconciliation = mutation({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		await ctx.scheduler.runAfter(0, internal.iam.actions.reconcile, {});
	},
});

export const ignoreDrift = mutation({
	args: { email: v.string() },
	handler: async (ctx, args) => {
		const caller = await requireRole(ctx, adminRoles);
		const email = normalizeEmail(args.email);
		const existingIgnore = await ctx.db
			.query("accessDriftIgnores")
			.withIndex("by_email", (q) => q.eq("email", email))
			.first();
		if (!existingIgnore)
			await ctx.db.insert("accessDriftIgnores", { email, ignoredBy: caller._id });

		const rows = await ctx.db
			.query("accessDrift")
			.withIndex("by_email", (q) => q.eq("email", email))
			.collect();
		await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
	},
});

export { requestReconciliation as checkNow };
