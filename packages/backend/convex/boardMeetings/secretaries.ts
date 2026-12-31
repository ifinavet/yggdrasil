import { DEPUTY_LEADER, LEADER } from "@workspace/shared/organization/position";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";
import { formatFullName } from "../users/names";
import { loadBoard } from "../users/organization/queries";
import type { Meeting, Settings } from "./rules";

const EXCLUDED_POSITIONS = new Set([LEADER, DEPUTY_LEADER]);

export type BoardMember = Readonly<{
	userId: Id<"users">;
	name: string;
	position: string;
	included: boolean;
}>;

type Overrides = Settings["secretaryOverrides"];

function formatShortName(user: Doc<"users">, users: readonly Doc<"users">[]) {
	const hasSharedFirstName = users.some(
		({ _id, firstName }) => _id !== user._id && firstName === user.firstName,
	);
	return hasSharedFirstName ? formatFullName(user) : user.firstName;
}

export async function listBoardMembers(
	ctx: QueryCtx,
	overrides: Overrides = [],
): Promise<BoardMember[]> {
	const board = (await loadBoard(ctx)).flatMap(({ user, position }) =>
		user ? [{ user, position: position.name }] : [],
	);
	const users = board.map(({ user }) => user);
	const inclusionByUserId = new Map(overrides.map(({ userId, included }) => [userId, included]));
	return board.map(({ user, position }) => ({
		userId: user._id,
		name: formatShortName(user, users),
		position,
		included: inclusionByUserId.get(user._id) ?? !EXCLUDED_POSITIONS.has(position),
	}));
}

export function findBoardChair(board: readonly BoardMember[]) {
	return board.find(({ position }) => position === LEADER);
}

export function buildSecretaryOverrides(
	board: readonly BoardMember[],
	secretaries: readonly Id<"users">[],
): NonNullable<Overrides> {
	return board
		.map(({ userId, position }) => ({
			userId,
			included: secretaries.includes(userId),
			byDefault: !EXCLUDED_POSITIONS.has(position),
		}))
		.filter(({ included, byDefault }) => included !== byDefault)
		.map(({ userId, included }) => ({ userId, included }));
}

export function assignSecretaries(
	meetings: readonly Meeting[],
	board: readonly BoardMember[],
	isSkipped: (meeting: Meeting) => boolean,
): Map<Id<"boardMeetings">, Id<"users">> {
	const lastTurn = new Map<Id<"users">, number>();
	const assigned = new Map<Id<"boardMeetings">, Id<"users">>();
	const secretaryIds = board.filter(({ included }) => included).map(({ userId }) => userId);
	const findPreviousTurn = (userId: Id<"users">) => lastTurn.get(userId) ?? -1;

	for (const [turn, meeting] of meetings.entries()) {
		if (meeting.cancelled) continue;
		const secretary =
			meeting.secretary ??
			(isSkipped(meeting)
				? undefined
				: [...secretaryIds].sort((a, b) => findPreviousTurn(a) - findPreviousTurn(b))[0]);
		if (!secretary) continue;
		lastTurn.set(secretary, turn);
		assigned.set(meeting._id, secretary);
	}
	return assigned;
}

export async function loadSecretaryNames(
	ctx: QueryCtx,
	board: readonly BoardMember[],
	userIds: Iterable<Id<"users">>,
) {
	const names = new Map(board.map(({ userId, name }) => [userId, name]));
	const unlistedUserIds = [...new Set(userIds)].filter((userId) => !names.has(userId));
	const users = await Promise.all(unlistedUserIds.map((userId) => ctx.db.get(userId)));
	for (const user of users) if (user) names.set(user._id, formatFullName(user));
	return names;
}
