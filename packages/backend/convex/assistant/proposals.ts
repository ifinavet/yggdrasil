import { ConvexError, type Infer, v } from "convex/values";
import { api, internal } from "../_generated/api";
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
import { ACTIONS, describeActions } from "./actions";
import type { Card } from "./actions/define";
import { actionInput, proposalState } from "./schema";

const MAX_ERASED_PROPOSALS = 50;
type ActionRequest = { action: string; input: Infer<typeof actionInput> };

const STRAFFEPILS_ACTION = "boardMeetings.giveStraffepils";

const CHANNEL_ERROR =
	"Det gjelder en student, så det kan ikke gjøres i en kanal. Be brukeren skrive til deg i en direktemelding.";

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

async function buildActionCard(ctx: MutationCtx, request: ActionRequest): Promise<Card | string> {
	try {
		await ctx.runMutation(internal.assistant.proposals.rehearse, request);
	} catch (error) {
		if (!(error instanceof ConvexError)) throw error;
		return error.data?.card ?? String(error.data);
	}
	throw new Error("A rehearsal must never be saved");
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
	args: { action: v.string(), input: actionInput },
	returns: v.null(),
	handler: async (ctx, request) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		const actionPlan = await planAction(ctx, userId, request);
		await actionPlan.save();
		throw new ConvexError({ card: actionPlan.card });
	},
});

export const propose = internalMutation({
	args: { action: v.string(), input: actionInput, isChannel: v.optional(v.boolean()) },
	returns: v.union(v.object({ proposalId }), v.object({ problem: v.string() })),
	handler: async (ctx, { isChannel, ...request }) => {
		const { _id: userId } = await requireRole(ctx, internalRoles);
		if (isChannel && ACTIONS.get(request.action)?.isPrivate) return { problem: CHANNEL_ERROR };
		const card = await buildActionCard(ctx, request);
		if (typeof card === "string") return { problem: card };
		return {
			proposalId: await ctx.db.insert("assistantProposals", {
				userId,
				...request,
				card,
				isAttached: false,
				status: "open",
			}),
		};
	},
});

export const get = query({
	args: { proposalId },
	returns: v.union(
		v.null(),
		v.object({
			...proposalState,
			isStraffepils: v.boolean(),
			undoDeadline: v.optional(v.number()),
		}),
	),
	handler: async (ctx, args) => {
		const proposal = await findUserProposal(ctx, args.proposalId);
		return (
			proposal && {
				card: proposal.card,
				status: proposal.status,
				isOutdated: proposal.isOutdated,
				cardVersion: proposal.cardVersion,
				isStraffepils: proposal.action === STRAFFEPILS_ACTION,
				undoDeadline: (proposal.deletion ?? proposal.meetingUndo)?.undoUntil,
			}
		);
	},
});

export const confirm = mutation({
	args: { proposalId, cardVersion: v.optional(v.number()) },
	returns: v.null(),
	handler: async (ctx, { cardVersion, ...args }) => {
		const proposal = await requireUserProposal(ctx, args.proposalId);
		const isCurrentCard = cardVersion === undefined || cardVersion === (proposal.cardVersion ?? 0);
		if (proposal.status === "open" && isCurrentCard) await confirmProposal(ctx, proposal);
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
			await ctx.runMutation(api.boardMeetings.meetings.undo, { meetingId: meetingUndo.meetingId });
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
		const lines = userProposals.map((proposal) => {
			const { title, changes } = proposal.card;
			const values = changes.map(({ label, to }) => `${label}: ${to.slice(0, 200)}`).join(", ");
			const summary = isPrivateAction(proposal) ? "" : ` (${values})`;
			return `- ${title}${summary}: ${OUTCOMES[proposal.status === "open" ? "superseded" : proposal.status]}`;
		});
		return lines.length > 0 ? ["Forslagene i samtalen så langt:", ...lines].join("\n") : "";
	},
});

export async function attachProposals(
	ctx: MutationCtx,
	proposalIds: readonly Id<"assistantProposals">[] = [],
) {
	for (const id of proposalIds) await ctx.db.patch(id, { isAttached: true });
}

export async function removeProposals(
	ctx: MutationCtx,
	proposalIds: readonly Id<"assistantProposals">[] = [],
) {
	for (const id of proposalIds) if (await ctx.db.get(id)) await ctx.db.delete(id);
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
	for (const { _id } of expiredProposals) await ctx.db.delete(_id);
	return expiredProposals.length === MAX_ERASED_PROPOSALS;
}
