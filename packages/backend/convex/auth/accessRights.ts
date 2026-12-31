import { ACCESS_RIGHT_LABELS } from "@workspace/shared/constants";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { findAccountByEmail } from "../iam/accounts";
import { recordChange } from "../users/organization/history";
import { getCurrentUser, getCurrentUserOrThrow } from "./currentUser";

export const accessRoles = v.union(
	v.literal("super-admin"),
	v.literal("admin"),
	v.literal("editor"),
	v.literal("internal"),
);

export type AccessRole = Infer<typeof accessRoles>;

export const superAdminRoles: readonly AccessRole[] = ["super-admin"];
export const adminRoles: readonly AccessRole[] = [...superAdminRoles, "admin"];
export const editorRoles: readonly AccessRole[] = [...adminRoles, "editor"];
export const internalRoles: readonly AccessRole[] = [...editorRoles, "internal"];

export async function getAssignedAccessRole(
	ctx: QueryCtx | MutationCtx,
	userId: Id<"users">,
): Promise<AccessRole | null> {
	const assignedRights = await ctx.db
		.query("accessRights")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();

	return assignedRights?.role ?? null;
}

export async function getAccessRole(
	ctx: QueryCtx | MutationCtx,
	userId: Id<"users">,
): Promise<AccessRole | null> {
	return (await getAssignedAccessRole(ctx, userId)) ?? (await findLinkedAccessRole(ctx, userId));
}

export async function findLinkedUserId(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
	const user = await ctx.db.get(userId);
	if (!user?.email) return null;
	const account = await findAccountByEmail(ctx, user.email);
	if (account?.stage !== "active" || !account.userId || account.userId === userId) return null;
	return account.userId;
}

async function findLinkedAccessRole(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
	const linkedId = await findLinkedUserId(ctx, userId);
	if (!linkedId) return null;
	const role = await getAssignedAccessRole(ctx, linkedId);
	return role === "super-admin" ? "admin" : role;
}

export async function hasUserRole(
	ctx: QueryCtx | MutationCtx,
	userId: Id<"users">,
	allowedRoles: readonly AccessRole[],
): Promise<boolean> {
	const assignedRole = await getAccessRole(ctx, userId);
	return assignedRole !== null && allowedRoles.includes(assignedRole);
}

export const isSuperAdmin = (ctx: QueryCtx, userId: Id<"users">) =>
	hasUserRole(ctx, userId, superAdminRoles);
export const isAdmin = (ctx: QueryCtx, userId: Id<"users">) => hasUserRole(ctx, userId, adminRoles);
export const isEditor = (ctx: QueryCtx, userId: Id<"users">) =>
	hasUserRole(ctx, userId, editorRoles);

export async function hasCurrentUserRole(
	ctx: QueryCtx | MutationCtx,
	allowedRoles: readonly AccessRole[],
): Promise<boolean> {
	const currentUser = await getCurrentUser(ctx);
	if (!currentUser) return false;

	return await hasUserRole(ctx, currentUser._id, allowedRoles);
}

function describeAllowedRoles(allowedRoles: readonly AccessRole[]): string {
	const labels = allowedRoles.map((role) => ACCESS_RIGHT_LABELS[role]);
	const lastRole = labels.at(-1);
	if (!lastRole) return "";

	const earlierRoles = labels.slice(0, -1);
	if (earlierRoles.length === 0) return lastRole;

	return `${earlierRoles.join(", ")} eller ${lastRole}`;
}

export async function requireRole(
	ctx: QueryCtx | MutationCtx,
	allowedRoles: readonly AccessRole[],
): Promise<Doc<"users">> {
	const currentUser = await getCurrentUserOrThrow(ctx);

	if (!(await hasUserRole(ctx, currentUser._id, allowedRoles))) {
		throw new ConvexError(
			`Unauthorized: Du har ikke tilgang til denne handlingen. Krever rollen: ${describeAllowedRoles(allowedRoles)}.`,
		);
	}

	return currentUser;
}

export const currentRole = query({
	args: {},
	returns: v.union(accessRoles, v.null()),
	handler: async (ctx) => {
		const currentUser = await getCurrentUser(ctx);
		return currentUser && (await getAccessRole(ctx, currentUser._id));
	},
});

export const checkRights = query({
	args: {
		right: v.array(accessRoles),
	},
	handler: async (ctx, { right }) => {
		const currentUser = await getCurrentUser(ctx);
		if (!currentUser) return false;

		return await hasUserRole(ctx, currentUser._id, right);
	},
});

export async function isLastSuperAdmin(ctx: QueryCtx, userId: Id<"users">): Promise<boolean> {
	if ((await getAssignedAccessRole(ctx, userId)) !== "super-admin") return false;

	const superAdmins = await ctx.db
		.query("accessRights")
		.withIndex("by_role", (q) => q.eq("role", "super-admin"))
		.take(2);
	return superAdmins.length <= 1;
}

async function requireRemainingSuperAdmin(
	ctx: MutationCtx,
	userId: Id<"users">,
	newRole: AccessRole | null,
): Promise<void> {
	if (newRole !== "super-admin" && (await isLastSuperAdmin(ctx, userId))) {
		throw new ConvexError("Kan ikke fjerne den siste super-administratoren.");
	}
}

export async function assignAccessRole(
	ctx: MutationCtx,
	userId: Id<"users">,
	role: AccessRole,
	changedBy: Id<"users"> | undefined,
): Promise<void> {
	await requireRemainingSuperAdmin(ctx, userId, role);

	const usersRights = await ctx.db
		.query("accessRights")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();

	if (usersRights) {
		await ctx.db.patch(usersRights._id, { role });
	} else {
		await ctx.db.insert("accessRights", { userId, role });
	}
	await recordChange(ctx, userId, { role: usersRights?.role }, { role }, changedBy);
}

export async function findRevocableAccessRight(
	ctx: MutationCtx,
	userId: Id<"users">,
): Promise<Doc<"accessRights"> | null> {
	await requireRemainingSuperAdmin(ctx, userId, null);

	return await ctx.db
		.query("accessRights")
		.withIndex("by_userId", (q) => q.eq("userId", userId))
		.first();
}

export async function requireRightToManageRole(
	ctx: MutationCtx,
	userId: Id<"users">,
): Promise<void> {
	const role = await getAccessRole(ctx, userId);
	if (role !== null && role !== "internal") await requireRole(ctx, superAdminRoles);
}

export const upsertAccessRights = mutation({
	args: {
		userId: v.id("users"),
		role: accessRoles,
	},
	handler: async (ctx, { userId, role }) => {
		const caller = await requireRole(ctx, superAdminRoles);

		await assignAccessRole(ctx, userId, role, caller._id);
	},
});
