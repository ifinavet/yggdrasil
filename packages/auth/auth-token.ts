import { cache } from "react";
import { auth } from "./server";

export const getAuthToken = cache(
	async () => (await (await auth()).getToken({ template: "convex" })) ?? undefined,
);
