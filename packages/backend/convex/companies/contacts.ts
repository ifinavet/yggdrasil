import { companyContactSchema } from "@workspace/shared/companies/contact";
import { normalizeEmail } from "@workspace/shared/iam";
import { buildNameKey } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, internalRoles, requireRole } from "../auth/accessRights";
import { deletionReceipt, softDelete } from "../deletions/softDelete";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { parseOrThrow } from "../lib/validators";

type Contact = { name: string; email?: string; phone?: string };

function cleanContact({ name, ...input }: Contact): Contact {
	const email = input.email && normalizeEmail(input.email);
	const phone = input.phone?.trim();
	return { name: name.trim(), ...(email ? { email } : {}), ...(phone ? { phone } : {}) };
}

export function listContacts(ctx: QueryCtx, companyId: Id<"companies">) {
	return ctx.db
		.query("companyContacts")
		.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
		.collect();
}

function findMatchingContact(contacts: Doc<"companyContacts">[], { name, email }: Contact) {
	const namesakes = contacts.filter(
		(contact) => !(contact.email && email) && buildNameKey(contact.name) === buildNameKey(name),
	);
	return (
		contacts.find((contact) => email && contact.email === email) ??
		namesakes.find((contact) => !contact.email) ??
		namesakes[0]
	);
}

export async function upsertContact(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	input: Contact,
): Promise<Id<"companyContacts"> | null> {
	const contact = cleanContact(input);
	if (!contact.name || !(contact.email || contact.phone)) return null;

	const existingContact = findMatchingContact(await listContacts(ctx, companyId), contact);
	if (!existingContact) return await ctx.db.insert("companyContacts", { companyId, ...contact });
	await ctx.db.patch(existingContact._id, contact);
	return existingContact._id;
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
		return (await listContacts(ctx, companyId))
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
		const contactInput = parseOrThrow(companyContactSchema, input, "Ugyldig kontaktperson.");

		const contact = {
			name: contactInput.name,
			email: contactInput.email || undefined,
			phone: contactInput.phone || undefined,
		};
		const contacts = await listContacts(ctx, companyId);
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
