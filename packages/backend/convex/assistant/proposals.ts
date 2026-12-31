import { ConvexError, type Infer, v } from "convex/values";
import { pick } from "convex-helpers";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalRoles, requireRole } from "../auth/accessRights";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../functions";
import {
	approveDraft,
	createDraft,
	draftView,
	formatDraft,
	isOpenDraft,
	loadDraft,
	removeDraft,
} from "../mail/drafts";
import { ACTIONS, describeActions } from "./actions";
import type { Card } from "./actions/define";
import { actionInput, proposalState } from "./schema";

const MAX_ERASED_PROPOSALS = 50;
export type ActionRequest = { action: string; input: Infer<typeof actionInput> };

const STRAFFEPILS_ACTION = "boardMeetings.giveStraffepils";

const CHANNEL_ERROR =
	"Det gjelder en student, så det kan ikke gjøres i en kanal. Be brukeren skrive til deg i en direktemelding.";

const CHANNEL_EMAIL_ERROR =
	"E-posten går til noen som ikke er registrert som kontaktperson for en bedrift, så den kan ikke lages i en kanal. Be brukeren skrive til deg i en direktemelding.";

const ACCESS_ERROR = "Du har ikke tilgang til å gjøre dette i Bifrost.";

const proposalId = v.id("assistantProposals");

const OUTCOMES: Record<Doc<"assistantProposals">["status"], string> = {
	open: "venter på at brukeren bekrefter",
	done: "bekreftet av brukeren og lagret",
	cancelled: "avbrutt av brukeren",
	superseded:
		"lukket uten å bli lagret, fordi brukeren skrev en ny melding i stedet for å bekrefte",
};

const isPrivateAction = ({ action }: Pick<Doc<"assistantProposals">, "action">) =>
	ACTIONS.get(action)?.isPrivate ?? true;

const getFingerprint = ({ title, changes, path }: Card) =>
	JSON.stringify([title, path, changes.map(({ label, from, to }) => [label, from, to])]);

async function planAction(
	ctx: MutationCtx,
	userId: Id<"users">,
	{ action: name, input }: ActionRequest,
) {
	const action = ACTIONS.get(name);
	if (!action) throw new ConvexError("Handlingen finnes ikke. Se navnene i find_actions.");
	if (!(await action.isAllowed(ctx, userId))) throw new ConvexError(ACCESS_ERROR);
	return await action.plan(ctx, input);
}

async function findUserProposal(ctx: QueryCtx, id: Id<"assistantProposals">) {
	const { _id: userId } = await requireRole(ctx, internalRoles);
	const proposal = await ctx.db.get(id);
	return proposal?.userId === userId ? proposal : null;
}

async function requireUserProposal(ctx: QueryCtx, id: Id<"assistantProposals">) {
	const proposal = await findUserProposal(ctx, id);
	if (!proposal) throw new ConvexError("Forslaget er slettet. Be om et nytt.");
	return proposal;
}

async function confirmEmail(
	ctx: MutationCtx,
	{ _id, draftId }: { _id: Id<"assistantProposals">; draftId: Id<"emailDrafts"> },
	version?: number,
) {
	await approveDraft(ctx, { draftId, version });
	await ctx.db.patch(_id, { status: "done" });
}

async function confirmProposal(ctx: MutationCtx, proposal: Doc<"assistantProposals">) {
	const actionPlan = await planAction(ctx, proposal.userId, proposal);
	if (getFingerprint(actionPlan.card) !== getFingerprint(proposal.card)) {
		await ctx.db.patch(proposal._id, {
			card: actionPlan.card,
			isOutdated: true,
			cardVersion: (proposal.cardVersion ?? 0) + 1,
		});
		return;
	}
	const undoReceipts = await actionPlan.save();
	await ctx.db.patch(proposal._id, { status: "done", isOutdated: undefined, ...undoReceipts });
}

export const listActions = internalQuery({
	args: { area: v.optional(v.string()) },
	returns: v.string(),
	handler: async (ctx, { area }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		return await describeActions(ctx, userId, area);
	},
});

export const rehearse = internalMutation({
	args: { action: v.string(), input: actionInput, isChannel: v.optional(v.boolean()) },
	returns: v.null(),
	handler: async (ctx, { isChannel, ...request }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		if (isChannel && ACTIONS.get(request.action)?.isPrivate) throw new ConvexError(CHANNEL_ERROR);
		const { card, email, save } = await planAction(ctx, userId, request);
		if (email && !(await isOpenDraft(ctx, await createDraft(ctx, email))) && isChannel)
			throw new ConvexError(CHANNEL_EMAIL_ERROR);
		await save();
		throw new ConvexError({ card, email });
	},
});

export const get = query({
	args: { proposalId },
	returns: v.union(
		v.null(),
		v.object({
			...proposalState,
			isStraffepils: v.boolean(),
			destructiveLabel: v.optional(v.string()),
			undoDeadline: v.optional(v.number()),
			email: v.optional(draftView),
		}),
	),
	handler: async (ctx, args) => {
		const proposal = await findUserProposal(ctx, args.proposalId);
		if (!proposal) return null;
		const email = proposal.draftId && (await loadDraft(ctx, proposal.draftId));
		return {
			card: proposal.card,
			status: proposal.status,
			isOutdated: proposal.isOutdated,
			cardVersion: email?.version ?? proposal.cardVersion,
			isStraffepils: proposal.action === STRAFFEPILS_ACTION,
			destructiveLabel: ACTIONS.get(proposal.action)?.destructiveLabel,
			undoDeadline: (proposal.deletion ?? proposal.meetingUndo)?.undoUntil,
			email,
		};
	},
});

export const confirm = mutation({
	args: { proposalId, cardVersion: v.optional(v.number()) },
	returns: v.null(),
	handler: async (ctx, { cardVersion, ...args }) => {
		const { draftId, ...proposal } = await requireUserProposal(ctx, args.proposalId);
		const isOpen = proposal.status === "open";
		const isCurrent = cardVersion === undefined || cardVersion === (proposal.cardVersion ?? 0);
		if (isOpen && draftId) await confirmEmail(ctx, { _id: proposal._id, draftId }, cardVersion);
		else if (isOpen && isCurrent) await confirmProposal(ctx, proposal);
		return null;
	},
});

export const cancel = mutation({
	args: { proposalId },
	returns: v.null(),
	handler: async (ctx, args) => {
		const { _id, status } = await requireUserProposal(ctx, args.proposalId);
		if (status === "open") await ctx.db.patch(_id, { status: "cancelled", isOutdated: undefined });
		return null;
	},
});

export const undo = mutation({
	args: { proposalId },
	returns: v.null(),
	handler: async (ctx, args) => {
		const proposal = await requireUserProposal(ctx, args.proposalId);
		const { straffepilsId, deletion, meetingUndo } = proposal;
		if (straffepilsId && (await ctx.db.get(straffepilsId))) await ctx.db.delete(straffepilsId);
		if (deletion)
			await ctx.runMutation(api.deletions.mutations.undo, { deletionId: deletion.deletionId });
		if (meetingUndo)
			await ctx.runMutation(
				api.boardMeetings.meetings.undo,
				pick(meetingUndo, ["meetingId", "announceAfter"]),
			);
		if (straffepilsId || deletion || meetingUndo)
			await ctx.db.patch(proposal._id, {
				status: "open",
				straffepilsId: undefined,
				deletion: undefined,
				meetingUndo: undefined,
			});
		return null;
	},
});

export const closeProposals = internalMutation({
	args: { proposalIds: v.array(proposalId) },
	returns: v.string(),
	handler: async (ctx, { proposalIds }) => {
		const proposals = await Promise.all(proposalIds.map((id) => findUserProposal(ctx, id)));
		const userProposals = proposals.filter((proposal) => proposal !== null);
		for (const { _id, status } of userProposals)
			if (status === "open")
				await ctx.db.patch(_id, { status: "superseded", isOutdated: undefined });
		const lines = await Promise.all(
			userProposals.map(async (proposal) => {
				const { title, changes } = proposal.card;
				const outcome = OUTCOMES[proposal.status === "open" ? "superseded" : proposal.status];
				if (proposal.draftId)
					return `- ${title}: ${outcome}\n${formatDraft(await loadDraft(ctx, proposal.draftId))}`;
				const values = changes.map(({ label, to }) => `${label}: ${to.slice(0, 200)}`).join(", ");
				const summary = isPrivateAction(proposal) ? "" : ` (${values})`;
				return `- ${title}${summary}: ${outcome}`;
			}),
		);
		return lines.length > 0 ? ["Forslagene i samtalen så langt:", ...lines].join("\n") : "";
	},
});

export async function attachProposals(
	ctx: MutationCtx,
	proposalIds: readonly Id<"assistantProposals">[] = [],
) {
	for (const id of proposalIds) await ctx.db.patch(id, { isAttached: true });
}

async function removeProposal(
	ctx: MutationCtx,
	{ _id, draftId }: Pick<Doc<"assistantProposals">, "_id" | "draftId">,
) {
	if (draftId) await removeDraft(ctx, draftId);
	await ctx.db.delete(_id);
}

export async function removeProposals(
	ctx: MutationCtx,
	proposalIds: readonly Id<"assistantProposals">[] = [],
) {
	for (const id of proposalIds) {
		const proposal = await ctx.db.get(id);
		if (proposal) await removeProposal(ctx, proposal);
	}
}

export async function eraseProposals(
	ctx: MutationCtx,
	{ userId, until }: { userId?: Id<"users">; until: number },
) {
	const proposals = ctx.db.query("assistantProposals");
	const expiredProposals = await (userId
		? proposals.withIndex("by_userId", (q) => q.eq("userId", userId).lt("_creationTime", until + 1))
		: proposals.withIndex("by_isAttached", (q) =>
				q.eq("isAttached", false).lte("_creationTime", until),
			)
	).take(MAX_ERASED_PROPOSALS);
	for (const proposal of expiredProposals) await removeProposal(ctx, proposal);
	return expiredProposals.length === MAX_ERASED_PROPOSALS;
}
