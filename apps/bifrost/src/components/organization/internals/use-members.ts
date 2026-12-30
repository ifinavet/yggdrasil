import type { api } from "@workspace/backend/convex/api";
import { type Preloaded, usePreloadedQuery } from "convex/react";
import type { Member } from "./members";

export type PreloadedMembers = Readonly<{
	internals: Preloaded<typeof api.users.organization.queries.getAllInternals>;
	pending: Preloaded<typeof api.users.organization.queries.getPendingMembers>;
}>;

export function useMembers({ internals, pending }: PreloadedMembers): readonly Member[] {
	return [...usePreloadedQuery(internals), ...usePreloadedQuery(pending)];
}
