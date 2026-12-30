import type { api } from "@workspace/backend/convex/api";
import type { FunctionReturnType } from "convex/server";

export type PublishedEvent = FunctionReturnType<typeof api.events.queries.getEvent>;
