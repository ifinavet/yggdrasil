import { billingAddressSchema, maskEmail } from "@workspace/shared/companies/billing-address";
import { ConvexError, type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, internalRoles, requireRole } from "../auth/accessRights";
import { purge, withDeleted } from "../deletions/database";
import { deletionReceipt, softDelete } from "../deletions/softDelete";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { parseOrThrow } from "../lib/validators";
import type { billingFields, savedBilling } from "./schema";

type Address = Pick<Doc<"billingAddresses">, "address" | "email">;
type Billing = Infer<typeof savedBilling>;
type BillingInput = Infer<typeof billingFields>;

const addressRow = v.object({
	_id: v.id("billingAddresses"),
	address: v.string(),
	email: v.string(),
});

const buildAddressKey = ({ address, email }: Address) =>
	`${address.trim().replaceAll(/\s+/g, " ")}\n${email.trim()}`.toLowerCase();

export function listBillingAddresses(ctx: QueryCtx, companyId: Id<"companies">) {
	return ctx.db
		.query("billingAddresses")
		.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
		.collect();
}

export async function findOrInsertAddress(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	{ address, email }: Address,
): Promise<Id<"billingAddresses">> {
	const key = buildAddressKey({ address, email });
	const existingAddress = (await listBillingAddresses(ctx, companyId)).find(
		(row) => buildAddressKey(row) === key,
	);
	return (
		existingAddress?._id ?? (await ctx.db.insert("billingAddresses", { companyId, address, email }))
	);
}

export async function requireBillingAddress(
	ctx: QueryCtx,
	companyId: Id<"companies"> | undefined,
	addressId: string,
): Promise<Id<"billingAddresses">> {
	const id = ctx.db.normalizeId("billingAddresses", addressId);
	const saved = id ? await ctx.db.get(id) : null;
	if (!companyId || saved?.companyId !== companyId) {
		throw new ConvexError("Fakturaadressen finnes ikke lenger. Velg en annen.");
	}
	return saved._id;
}

function trimAddress({ address = "", email = "" }: Omit<BillingInput, "addressId">): Address {
	return { address: address.trim(), email: email.trim() };
}

export async function linkBilling(
	ctx: MutationCtx,
	companyId: Id<"companies"> | undefined,
	{ addressId, ...billingInput }: Omit<BillingInput, "addressId"> & { addressId?: string },
	linkedAddressId?: Id<"billingAddresses">,
): Promise<Billing> {
	const { reference, ehfInvoice } = billingInput;
	if (addressId && addressId === linkedAddressId)
		return { addressId: linkedAddressId, reference, ehfInvoice };
	return {
		addressId: addressId
			? await requireBillingAddress(ctx, companyId, addressId)
			: await ctx.db.insert("billingAddresses", trimAddress(billingInput)),
		reference,
		ehfInvoice,
	};
}

export async function dropUnclaimedAddress(
	ctx: MutationCtx,
	addressId: Id<"billingAddresses"> | undefined,
): Promise<Address | null> {
	const saved = addressId ? await ctx.db.get(addressId) : null;
	if (!saved || saved.companyId) return null;
	await purge(ctx, saved._id);
	return saved;
}

export async function claimBilling(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	billing: Billing,
): Promise<Billing> {
	const unclaimedAddress = await dropUnclaimedAddress(ctx, billing.addressId);
	if (!unclaimedAddress) return billing;
	return { ...billing, addressId: await findOrInsertAddress(ctx, companyId, unclaimedAddress) };
}

export const resolvedBilling = v.object({
	address: v.optional(v.string()),
	email: v.optional(v.string()),
	reference: v.optional(v.string()),
});

export async function resolveBilling(ctx: QueryCtx, billing: BillingInput | undefined) {
	const { addressId, address, email, reference } = billing ?? {};
	const saved = addressId ? await withDeleted(ctx).get(addressId) : null;
	return { address: saved?.address ?? address, email: saved?.email ?? email, reference };
}

export const list = query({
	args: { companyId: v.id("companies") },
	returns: v.array(addressRow),
	handler: async (ctx, { companyId }) => {
		await requireRole(ctx, internalRoles);
		return (await listBillingAddresses(ctx, companyId)).map(({ _id, address, email }) => ({
			_id,
			address,
			email,
		}));
	},
});

export const listMaskedAddresses = query({
	args: { companyId: v.id("companies") },
	returns: v.array(addressRow),
	handler: async (ctx, { companyId }) =>
		(await listBillingAddresses(ctx, companyId))
			.filter(({ address, email }) => address && email)
			.map(({ _id, address, email }) => ({ _id, address, email: maskEmail(email) })),
});

export const save = mutation({
	args: {
		companyId: v.id("companies"),
		addressId: v.optional(v.id("billingAddresses")),
		address: v.string(),
		email: v.string(),
	},
	returns: v.null(),
	handler: async (ctx, { companyId, addressId, ...input }) => {
		await requireRole(ctx, adminRoles);
		if (!(await ctx.db.get(companyId))) throw new ConvexError("Fant ikke bedriften.");
		const fields = parseOrThrow(billingAddressSchema, input, "Ugyldig fakturaadresse.");
		const addresses = await listBillingAddresses(ctx, companyId);
		if (addressId && !addresses.some(({ _id }) => _id === addressId)) {
			throw new ConvexError("Fant ikke fakturaadressen.");
		}
		const key = buildAddressKey(fields);
		if (addresses.some((row) => row._id !== addressId && buildAddressKey(row) === key)) {
			throw new ConvexError("Fakturaadressen er allerede lagt til.");
		}
		if (addressId) await ctx.db.patch(addressId, fields);
		else await ctx.db.insert("billingAddresses", { companyId, ...fields });
		return null;
	},
});

export const remove = mutation({
	args: { addressId: v.id("billingAddresses") },
	returns: deletionReceipt,
	handler: async (ctx, { addressId }) => {
		const user = await requireRole(ctx, adminRoles);
		const address = await ctx.db.get(addressId);
		if (!address) throw new ConvexError("Fant ikke fakturaadressen.");
		return await softDelete(ctx, {
			kind: "billingAddress",
			actor: user._id,
			rows: { billingAddresses: [address] },
		});
	},
});

export { listMaskedAddresses as listMasked };
