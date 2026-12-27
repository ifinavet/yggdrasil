import { MEMBER_FIELDS, type MemberField } from "@workspace/shared/organization/history";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../functions";
import { heldPosition } from "./heldPosition";
import { internalForUser } from "./helper";
import { groupName } from "./membership";

const MAX_CHANGES = 50;

type Member = Doc<"internals">;
type Untracked =
	| "_id"
	| "_creationTime"
	| "userId"
	| "deletedAt"
	| "contact"
	| "contactHistory"
	| "contactSkippedAt";
type Fields = Omit<Member, Untracked>;
type Tracked = Exclude<
	keyof Fields,
	"groupId" | "positionId" | "position" | "positionEmail" | "rank" | "termStartsOn"
>;
type History = NonNullable<Member["contactHistory"]>;
type Values = Partial<Record<MemberField, string>>;
type Editor = Id<"users"> | undefined;

export function withChanges(
	history: History | undefined,
	before: Values,
	after: Values,
	changedBy: Editor,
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
	before: Values,
	after: Values,
	changedBy: Editor,
) {
	const member = await internalForUser(ctx, userId);
	if (!member) return;
	await ctx.db.patch(member._id, {
		contactHistory: withChanges(member.contactHistory, before, after, changedBy),
	});
}

async function memberValues(
	ctx: QueryCtx,
	member: Member,
): Promise<Record<Tracked, string | undefined> & { position: string; group: string }> {
	const { termEndsOn, semesterPlanAccess } = member;
	return {
		position: (await heldPosition(ctx, member)).name,
		group: await groupName(ctx, member),
		termEndsOn,
		semesterPlanAccess: semesterPlanAccess ? "true" : "",
	};
}

export async function updateMember(
	ctx: MutationCtx,
	id: Id<"internals">,
	fields: Partial<Fields>,
	changedBy: Editor,
) {
	const member = await ctx.db.get(id);
	if (!member) throw new ConvexError("Fant ikke det interne medlemmet.");
	const [before, after] = await Promise.all([
		memberValues(ctx, member),
		memberValues(ctx, { ...member, ...fields }),
	]);
	await ctx.db.patch(id, {
		...fields,
		contactHistory: withChanges(member.contactHistory, before, after, changedBy),
	});
}
