import { MEMBER_FIELDS, type MemberField } from "@workspace/shared/organization/history";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../functions";
import { loadHeldPosition } from "./heldPosition";
import { findInternalByUser } from "./helper";
import { findGroupName } from "./membership";

const MAX_CHANGES = 50;

type InternalMember = Doc<"internals">;
type Untracked =
	| "_id"
	| "_creationTime"
	| "userId"
	| "deletedAt"
	| "contact"
	| "contactHistory"
	| "contactSkippedAt";
type Fields = Omit<InternalMember, Untracked>;
type Tracked = Exclude<keyof Fields, "groupId" | "positionId" | "termStartsOn">;
type History = NonNullable<InternalMember["contactHistory"]>;
type ContactValues = Partial<Record<MemberField, string>>;
type ChangedBy = Id<"users"> | undefined;

export function appendContactChanges(
	history: History | undefined,
	before: ContactValues,
	after: ContactValues,
	changedBy: ChangedBy,
): History {
	const changedAt = Date.now();
	const changes = MEMBER_FIELDS.filter(
		(field) => (before[field] ?? "") !== (after[field] ?? ""),
	).map((field) => ({
		field,
		before: before[field],
		after: after[field] ?? "",
		changedBy,
		changedAt,
	}));
	return [...(history ?? []), ...changes].slice(-MAX_CHANGES);
}

export async function recordChange(
	ctx: MutationCtx,
	userId: Id<"users">,
	before: ContactValues,
	after: ContactValues,
	changedBy: ChangedBy,
) {
	const member = await findInternalByUser(ctx, userId);
	if (!member) return;
	await ctx.db.patch(member._id, {
		contactHistory: appendContactChanges(member.contactHistory, before, after, changedBy),
	});
}

async function loadMemberValues(
	ctx: QueryCtx,
	member: InternalMember,
): Promise<Record<Tracked, string | undefined> & { position: string; group: string }> {
	const { termEndsOn, semesterPlanAccess } = member;
	return {
		position: (await loadHeldPosition(ctx, member)).name,
		group: await findGroupName(ctx, member),
		termEndsOn,
		semesterPlanAccess: semesterPlanAccess ? "true" : "",
	};
}

export async function updateMember(
	ctx: MutationCtx,
	id: Id<"internals">,
	fields: Partial<Fields>,
	changedBy: ChangedBy,
) {
	const member = await ctx.db.get(id);
	if (!member) throw new ConvexError("Fant ikke det interne medlemmet.");
	const [before, after] = await Promise.all([
		loadMemberValues(ctx, member),
		loadMemberValues(ctx, { ...member, ...fields }),
	]);
	await ctx.db.patch(id, {
		...fields,
		contactHistory: appendContactChanges(member.contactHistory, before, after, changedBy),
	});
}
