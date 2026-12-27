import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { findOrInsertContact, upsertContact } from "../companies/contacts";
import { hideDeletedFromWriter } from "../deletions/database";
import { type MutationCtx, mutation, type QueryCtx } from "../functions";
import { migrations } from "../migrations";

export const listingContact = v.object({
	contactId: v.optional(v.string()),
	name: v.string(),
	email: v.optional(v.string()),
	phone: v.optional(v.string()),
});

function storedContacts(ctx: QueryCtx, listingId: Id<"jobListings">) {
	return ctx.db
		.query("jobListingContacts")
		.withIndex("by_listingId", (q) => q.eq("listingId", listingId))
		.collect();
}

export async function listingContacts(ctx: QueryCtx, { _id, contactIds }: Doc<"jobListings">) {
	if (!contactIds) return await storedContacts(ctx, _id);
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

export const moveContacts = migrations.define({
	table: "jobListings",
	batchSize: 10,
	migrateOne: async (ctx, { _id, company, contactIds }) => {
		if (contactIds) return;
		const visible = { ...ctx, db: hideDeletedFromWriter(ctx.db) };
		const ids = new Set<Id<"companyContacts">>();
		for (const { name, email, phone } of await storedContacts(ctx, _id)) {
			ids.add(await findOrInsertContact(visible, company, { name, email, phone }));
		}
		return { contactIds: [...ids] };
	},
});

export const dropStored = migrations.define({
	table: "jobListingContacts",
	migrateOne: async (ctx, { _id }) => {
		await ctx.db.delete(_id);
	},
});

export const moveAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const { contacts } = internal.jobListings;
		await migrations.runSerially(ctx, [contacts.moveContacts, contacts.dropStored]);
		return null;
	},
});
