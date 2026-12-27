import { api } from "@workspace/backend/convex/api";
import { fetchQuery } from "convex/nextjs";
import type { FunctionReturnType } from "convex/server";
import { cache } from "react";
import { getAuthToken } from "./auth-token";

type AccessRole = NonNullable<FunctionReturnType<typeof api.auth.accessRights.currentRole>>;

export const getAccessRole = cache(async () => {
	const token = await getAuthToken();
	return await fetchQuery(api.auth.accessRights.currentRole, {}, { token });
});

async function callerHasRole(allowed: AccessRole[]) {
	const role = await getAccessRole();
	return role !== null && allowed.includes(role);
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
