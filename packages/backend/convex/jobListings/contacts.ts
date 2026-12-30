import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { upsertContact } from "../companies/contacts";
import type { MutationCtx, QueryCtx } from "../functions";

export const listingContact = v.object({
	contactId: v.optional(v.string()),
	name: v.string(),
	email: v.optional(v.string()),
	phone: v.optional(v.string()),
});

export async function findListingContacts(ctx: QueryCtx, { contactIds }: Doc<"jobListings">) {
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
