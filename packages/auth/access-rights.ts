import { api } from "@workspace/backend/convex/api";
import { fetchQuery } from "convex/nextjs";
import type { FunctionArgs } from "convex/server";
import { getAuthToken } from "./auth-token";

type AccessRole = FunctionArgs<typeof api.auth.accessRights.checkRights>["right"][number];

async function callerHasRole(right: AccessRole[]) {
	const token = await getAuthToken();
	return await fetchQuery(api.auth.accessRights.checkRights, { right }, { token });
}

export async function hasBasicRights() {
	return await callerHasRole(["internal", "editor", "admin", "super-admin"]);
}

export async function hasAdminRights() {
	return await callerHasRole(["admin", "super-admin"]);
}

export async function hasEditRights() {
	return await callerHasRole(["admin", "super-admin", "editor"]);
}

export async function hasAllRights() {
	return await callerHasRole(["super-admin"]);
}
