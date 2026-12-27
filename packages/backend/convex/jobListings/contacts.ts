import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { upsertContact } from "../companies/contacts";
import { type MutationCtx, mutation, type QueryCtx } from "../functions";
import { migrations } from "../migrations";

export const listingContact = v.object({
	contactId: v.optional(v.string()),
	name: v.string(),
	email: v.optional(v.string()),
	phone: v.optional(v.string()),
});

export async function listingContacts(ctx: QueryCtx, { contactIds }: Doc<"jobListings">) {
	const contacts = await Promise.all(contactIds.map((id) => ctx.db.get(id)));
	return contacts.filter((contact) => contact !== null);
}

export async function linkContacts(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	contacts: readonly (typeof listingContact.type)[],
): Promise<Id<"companyContacts">[]> {
	const ids = new Set<Id<"companyContacts">>();
	for (const { contactId, ...contact } of contacts) {
		const linkedId = contactId && ctx.db.normalizeId("companyContacts", contactId);
		const linked = linkedId ? await ctx.db.get(linkedId) : null;
		if (linkedId && !linked) continue;
		const id =
			linked?.companyId === companyId ? linked._id : await upsertContact(ctx, companyId, contact);
		if (id) ids.add(id);
	}
	return [...ids];
}

export const dropDeletedRows = migrations.define({
	table: "deletions",
	migrateOne: (_ctx, { rows }) => {
		const kept = rows.filter(({ table }) => table !== "jobListingContacts");
		if (kept.length < rows.length) return { rows: kept };
	},
});

export const dropAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runOne(ctx, internal.jobListings.contacts.dropDeletedRows);
		return null;
	},
});
