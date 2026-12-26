import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { accountForEmail } from "../iam/accounts";
import { getCurrentUser, getCurrentUserOrThrow } from "./currentUser";

/**
 * Defines the allowed access right roles.
 */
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

/**
 * Reads the access role assigned to a user.
 *
 * @param {QueryCtx | MutationCtx} ctx - The Convex query or mutation context.
 * @param {Id<"users">} userId - The id of the user to read the role for.
 *
 * @returns {Promise<AccessRole | null>} - The assigned role, or null when the user has none.
 */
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
	return (await getAssignedAccessRole(ctx, userId)) ?? (await linkedAccessRole(ctx, userId));
}

export async function linkedUserId(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
	const user = await ctx.db.get(userId);
	if (!user?.email) return null;
	const account = await accountForEmail(ctx, user.email);
	if (account?.stage !== "active" || !account.userId || account.userId === userId) return null;
	return account.userId;
}

async function linkedAccessRole(ctx: QueryCtx | MutationCtx, userId: Id<"users">) {
	const linkedId = await linkedUserId(ctx, userId);
	if (!linkedId) return null;
	const role = await getAssignedAccessRole(ctx, linkedId);
	return role === "super-admin" ? "admin" : role;
}

/**
 * Checks whether a user holds one of the allowed roles.
 *
 * @param {QueryCtx | MutationCtx} ctx - The Convex query or mutation context.
 * @param {Id<"users">} userId - The id of the user to check.
 * @param {readonly AccessRole[]} allowedRoles - The roles that grant access.
 *
 * @returns {Promise<boolean>} - Whether the user holds one of the allowed roles.
 */
export async function userHasRole(
	ctx: QueryCtx | MutationCtx,
	userId: Id<"users">,
	allowedRoles: readonly AccessRole[],
): Promise<boolean> {
	const assignedRole = await getAccessRole(ctx, userId);
	return assignedRole !== null && allowedRoles.includes(assignedRole);
}

/**
 * Checks whether the caller is signed in and holds one of the allowed roles.
 *
 * @param {QueryCtx | MutationCtx} ctx - The Convex query or mutation context.
 * @param {readonly AccessRole[]} allowedRoles - The roles that grant access.
 *
 * @returns {Promise<boolean>} - Whether the caller holds one of the allowed roles.
 */
export async function currentUserHasRole(
	ctx: QueryCtx | MutationCtx,
	allowedRoles: readonly AccessRole[],
): Promise<boolean> {
	const currentUser = await getCurrentUser(ctx);
	if (!currentUser) return false;

	return await userHasRole(ctx, currentUser._id, allowedRoles);
}

/**
 * Describes the allowed roles as a Norwegian list for error messages.
 *
 * @param {readonly AccessRole[]} allowedRoles - The roles that grant access.
 *
 * @returns {string} - The roles joined into a readable list.
 */
function describeAllowedRoles(allowedRoles: readonly AccessRole[]): string {
	const lastRole = allowedRoles.at(-1);
	if (!lastRole) return "";

	const earlierRoles = allowedRoles.slice(0, -1);
	if (earlierRoles.length === 0) return lastRole;

	return `${earlierRoles.join(", ")} eller ${lastRole}`;
}

/**
 * Resolves the current user and requires that they hold one of the allowed roles.
 *
 * @param {QueryCtx | MutationCtx} ctx - The Convex query or mutation context.
 * @param {readonly AccessRole[]} allowedRoles - The roles that grant access.
 *
 * @throws - An error if the current user cannot be resolved or lacks the allowed roles.
 * @returns {Promise<Doc<"users">>} - The current user document.
 */
export async function requireRole(
	ctx: QueryCtx | MutationCtx,
	allowedRoles: readonly AccessRole[],
): Promise<Doc<"users">> {
	const currentUser = await getCurrentUserOrThrow(ctx);

	if (!(await userHasRole(ctx, currentUser._id, allowedRoles))) {
		throw new ConvexError(
			`Unauthorized: Du har ikke tilgang til denne handlingen. Krever rollen: ${describeAllowedRoles(allowedRoles)}.`,
		);
	}

	return currentUser;
}

/**
 * Checks whether the current user has one of the requested roles.
 *
 * @param {("super-admin" | "admin" | "editor" | "internal")[]} right - The allowed roles to check against.
 *
 * @returns {boolean} - Whether the current user has one of the requested roles.
 */
export const checkRights = query({
	args: {
		right: v.array(accessRoles),
	},
	handler: async (ctx, { right }) => {
		const currentUser = await getCurrentUser(ctx);
		if (!currentUser) return false;

		return await userHasRole(ctx, currentUser._id, right);
	},
});

/**
 * Refuses a change that would leave the organization without a super-admin.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Id<"users">} userId - The id of the user whose role is changing.
 * @param {AccessRole | null} newRole - The role the user is getting, or null when it is revoked.
 *
 * @throws - An error if the user is the last super-admin and would lose that role.
 * @returns {Promise<void>} - Resolves when the change is allowed.
 */
async function requireRemainingSuperAdmin(
	ctx: MutationCtx,
	userId: Id<"users">,
	newRole: AccessRole | null,
): Promise<void> {
	if (newRole === "super-admin") return;
	if ((await getAssignedAccessRole(ctx, userId)) !== "super-admin") return;

	const superAdmins = await ctx.db
		.query("accessRights")
		.withIndex("by_role", (q) => q.eq("role", "super-admin"))
		.take(2);

	if (superAdmins.length <= 1) {
		throw new ConvexError("Kan ikke fjerne den siste super-administratoren.");
	}
}

/**
 * Creates or updates the access role assigned to a user, without checking the caller.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Id<"users">} userId - The id of the user whose role should be assigned.
 * @param {AccessRole} role - The role to assign.
 *
 * @returns {Promise<void>} - Resolves when the role has been assigned.
 */
export async function assignAccessRole(
	ctx: MutationCtx,
	userId: Id<"users">,
	role: AccessRole,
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
}

/**
 * Finds the access right to remove from a user, without checking the caller.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Id<"users">} userId - The id of the user whose role should be removed.
 *
 * @throws - An error if the user is the last super-admin.
 * @returns {Promise<Doc<"accessRights"> | null>} - The access right, or null when there is none.
 */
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

/**
 * Requires a super-admin caller before an internal, admin or super-admin role is granted, kept or removed.
 *
 * @param {MutationCtx} ctx - The Convex mutation context.
 * @param {Id<"users">} userId - The id of the user whose current role is about to be affected.
 *
 * @throws - An error if the user holds a role above internal and the caller is not a super-admin.
 * @returns {Promise<void>} - Resolves when the caller may proceed.
 */
export async function requireRightToManageRole(
	ctx: MutationCtx,
	userId: Id<"users">,
): Promise<void> {
	const role = await getAccessRole(ctx, userId);
	if (role !== null && role !== "internal") await requireRole(ctx, superAdminRoles);
}

/**
 * Creates or updates a user's access rights.
 *
 * @param {Id<"users">} userId - The id of the user whose rights should be updated.
 * @param {"super-admin" | "admin" | "editor" | "internal"} role - The role to assign.
 *
 * @throws - An error if the caller is unauthorized to change access rights.
 * @returns {null} - Returns null when the access rights are upserted successfully.
 */
export const upsertAccessRights = mutation({
	args: {
		userId: v.id("users"),
		role: accessRoles,
	},
	handler: async (ctx, { userId, role }) => {
		await requireRole(ctx, superAdminRoles);

		await assignAccessRole(ctx, userId, role);
	},
});
