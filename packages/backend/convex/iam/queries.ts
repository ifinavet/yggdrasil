import { isUioEmail } from "@workspace/shared/iam";
import { hasSearchWords, matchesSearch } from "@workspace/shared/utils";
import { v } from "convex/values";
import { asyncMap } from "convex-helpers";
import type { Doc } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { query } from "../functions";
import { formatFullName } from "../users/names";
import {
	getWorkspaceDomain,
	readGoogleConfig,
	readSlackConfig,
	readSlackInviteLink,
} from "./config";
import { findAccountName } from "./names";
import { isCurrentStage } from "./schema";

const MAX_ROWS = 200;
const SEARCH_CANDIDATES = 20;
const SEARCH_RESULTS = 8;
const isConnectionFailure = (message?: string) =>
	message?.startsWith("Google avviste innloggingen (") ||
	message?.startsWith("Google-tilkoblingen feilet.");

export const overview = query({
	args: {},
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);

		const loadLatestAccounts = (stage: Doc<"memberAccounts">["stage"]) =>
			ctx.db
				.query("memberAccounts")
				.withIndex("by_stage", (q) => q.eq("stage", stage))
				.order("desc")
				.take(MAX_ROWS);
		const [onboarding, active, offboarding, offboarded, cancelled] = await Promise.all([
			loadLatestAccounts("onboarding"),
			loadLatestAccounts("active"),
			loadLatestAccounts("offboarding"),
			loadLatestAccounts("offboarded"),
			loadLatestAccounts("cancelled"),
		]);

		const listedAccounts = [
			...onboarding,
			...active.filter((account) => !account.welcomeSentAt && account.lastError),
			...offboarding,
			...offboarded.filter((account) => account.slackUserId && !account.slackDeactivatedAt),
			...cancelled.filter((account) => account.lastError),
		];
		const accounts = await asyncMap(listedAccounts, async (account) => ({
			_id: account._id,
			name: formatFullName(await findAccountName(ctx, account)) || account.workspaceEmail,
			workspaceEmail: account.workspaceEmail,
			uioEmail: account.uioEmail,
			stage: account.stage,
			google: account.google,
			welcomeSent: account.welcomeSentAt !== undefined,
			slackLinked: account.slackUserId !== undefined,
			lastError: isConnectionFailure(account.lastError) ? undefined : account.lastError,
			googleConnectionBlocked: isConnectionFailure(account.lastError) === true,
			googleOwner: account.googleOwner,
			updatedAt: account.updatedAt,
		}));

		const driftRows = await ctx.db.query("accessDrift").take(MAX_ROWS);
		const resolved = await asyncMap(driftRows, async (row) => {
			if (row.kind === "member_google_suspended") return false;
			const owners = await ctx.db
				.query("memberAccounts")
				.withIndex("by_workspaceEmail", (q) => q.eq("workspaceEmail", row.email))
				.take(10);
			return owners.some((account) => isCurrentStage(account.stage));
		});
		const openDrift = driftRows.filter((_, index) => !resolved[index]);

		const connection = await ctx.db.query("iamGoogleConnection").unique();
		const legacyError = [...onboarding, ...active, ...offboarding, ...cancelled]
			.filter((account) => isConnectionFailure(account.lastError))
			.sort((a, b) => b.updatedAt - a.updatedAt)[0]?.lastError;
		return {
			googleConnectionError: connection ? connection.message : legacyError,
			domain: getWorkspaceDomain(),
			google: readGoogleConfig() !== null,
			slack: readSlackConfig() !== null,
			slackInvite: readSlackInviteLink() !== undefined,
			accounts,
			drift: openDrift.map(({ _id, kind, email, name }) => ({ _id, kind, email, name })),
		};
	},
});

export const searchUioUsers = query({
	args: { query: v.string() },
	handler: async (ctx, args) => {
		await requireRole(ctx, adminRoles);

		if (!hasSearchWords(args.query)) return [];
		const text = args.query.trim();

		const candidates = await Promise.all(
			(["email", "firstName", "lastName"] as const).map((field) =>
				ctx.db
					.query("users")
					.withSearchIndex(`search_${field}`, (q) => q.search(field, text))
					.take(SEARCH_CANDIDATES),
			),
		);

		const unique = new Map(candidates.flat().map((user) => [user._id, user]));
		return [...unique.values()]
			.filter((user) => isUioEmail(user.email))
			.filter((user) => matchesSearch([user.firstName, user.lastName, user.email], args.query))
			.slice(0, SEARCH_RESULTS)
			.map(({ _id, email, firstName, lastName }) => ({ userId: _id, email, firstName, lastName }));
	},
});
