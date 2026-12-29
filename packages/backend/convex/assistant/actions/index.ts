import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import * as boardMeetings from "./boardMeetings";
import type { Action } from "./define";
import * as events from "./events";
import * as resources from "./resources";

const ACTION_AREAS = { boardMeetings, events, resources };

export const ACTIONS: ReadonlyMap<string, Action> = new Map(
	Object.entries(ACTION_AREAS).flatMap(([area, actions]) =>
		Object.entries(actions).map(([name, action]) => [`${area}.${name}`, action]),
	),
);

export async function listAllowedActions(ctx: QueryCtx, userId: Id<"users">) {
	const allowedActions = await Promise.all(
		[...ACTIONS].map(async ([name, action]) =>
			(await action.isAllowed(ctx, userId)) ? [{ name, action }] : [],
		),
	);
	return allowedActions.flat();
}
