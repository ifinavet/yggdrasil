import { companyContactSchema } from "@workspace/shared/companies/contact";
import { nameKey } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, internalRoles, requireRole } from "../auth/accessRights";
import { deletionReceipt, softDelete } from "../deletions/softDelete";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";

type Contact = { name: string; email?: string; phone?: string };

function cleanContact({ name, ...input }: Contact): Contact {
	const email = input.email?.trim().toLowerCase();
	const phone = input.phone?.trim();
	return { name: name.trim(), ...(email ? { email } : {}), ...(phone ? { phone } : {}) };
}

export function contactsOf(ctx: QueryCtx, companyId: Id<"companies">) {
	return ctx.db
		.query("companyContacts")
		.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
		.collect();
}

function findKnown(contacts: Doc<"companyContacts">[], { name, email }: Contact) {
	return (
		contacts.find((known) => email && known.email === email) ??
		contacts.find((known) => !(known.email && email) && nameKey(known.name) === nameKey(name))
	);
}

export async function upsertContact(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	input: Contact,
): Promise<Id<"companyContacts"> | null> {
	const contact = cleanContact(input);
	if (!contact.name || !(contact.email || contact.phone)) return null;

	const known = findKnown(await contactsOf(ctx, companyId), contact);
	if (!known) return await ctx.db.insert("companyContacts", { companyId, ...contact });
	await ctx.db.patch(known._id, contact);
	return known._id;
}

export async function findOrInsertContact(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	input: Contact,
): Promise<Id<"companyContacts">> {
	const contact = cleanContact(input);
	const known = findKnown(await contactsOf(ctx, companyId), contact);
	return known?._id ?? (await ctx.db.insert("companyContacts", { companyId, ...contact }));
}

export const list = query({
	args: { companyId: v.id("companies") },
	returns: v.array(
		v.object({
			_id: v.id("companyContacts"),
			name: v.string(),
			email: v.optional(v.string()),
			phone: v.optional(v.string()),
		}),
	),
	handler: async (ctx, { companyId }) => {
		await requireRole(ctx, internalRoles);
		return (await contactsOf(ctx, companyId))
			.sort((a, b) => a.name.localeCompare(b.name, "nb"))
			.map(({ _id, name, email, phone }) => ({ _id, name, email, phone }));
	},
});

export const save = mutation({
	args: {
		companyId: v.id("companies"),
		contactId: v.optional(v.id("companyContacts")),
		name: v.string(),
		email: v.string(),
		phone: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, { companyId, contactId, ...input }) => {
		await requireRole(ctx, adminRoles);
		if (!(await ctx.db.get(companyId))) throw new ConvexError("Fant ikke bedriften.");
		const { data, error } = companyContactSchema.safeParse(input);
		if (!data) throw new ConvexError(error.issues[0]?.message ?? "Ugyldig kontaktperson.");

		const contact = {
			name: data.name,
			email: data.email || undefined,
			phone: data.phone || undefined,
		};
		const contacts = await contactsOf(ctx, companyId);
		if (contactId && !contacts.some(({ _id }) => _id === contactId)) {
			throw new ConvexError("Fant ikke kontaktpersonen.");
		}
		if (
			contact.email &&
			contacts.some(({ _id, email }) => _id !== contactId && email === contact.email)
		) {
			throw new ConvexError("E-postadressen tilhører en annen kontaktperson.");
		}
		if (contactId) await ctx.db.patch(contactId, contact);
		else await ctx.db.insert("companyContacts", { companyId, ...contact });
		return null;
	},
});

export const remove = mutation({
	args: { contactId: v.id("companyContacts") },
	returns: deletionReceipt,
	handler: async (ctx, { contactId }) => {
		const user = await requireRole(ctx, adminRoles);
		const contact = await ctx.db.get(contactId);
		if (!contact) throw new ConvexError("Fant ikke kontaktpersonen.");
		return await softDelete(ctx, {
			kind: "companyContact",
			actor: user._id,
			rows: { companyContacts: [contact] },
		});
	},
});
