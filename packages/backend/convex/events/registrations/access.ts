import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { isEventOrganizerOrAdmin } from "../helper";

export async function canManageRegistration(
	ctx: QueryCtx,
	{ userId, eventId }: Pick<Doc<"registrations">, "userId" | "eventId">,
	currentUserId: Id<"users">,
): Promise<boolean> {
	return userId === currentUserId || (await isEventOrganizerOrAdmin(ctx, eventId, currentUserId));
}
