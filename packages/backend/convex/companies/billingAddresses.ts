import { billingAddressSchema, maskEmail } from "@workspace/shared/companies/billing-address";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { adminRoles, internalRoles, requireRole, superAdminRoles } from "../auth/accessRights";
import { hideDeletedFromWriter, withDeleted } from "../deletions/database";
import { deletionReceipt, softDelete } from "../deletions/softDelete";
import { type MutationCtx, mutation, type QueryCtx, query } from "../functions";
import { parseOrThrow } from "../lib/validators";
import { migrations } from "../migrations";

type Address = Pick<Doc<"billingAddresses">, "address" | "email">;
type Billing = Doc<"companyApplications">["billing"];

const addressRow = v.object({
	_id: v.id("billingAddresses"),
	address: v.string(),
	email: v.string(),
});

const addressKey = ({ address, email }: Address) =>
	`${address.trim().replaceAll(/\s+/g, " ")}\n${email.trim()}`.toLowerCase();

export function billingAddressesOf(ctx: QueryCtx, companyId: Id<"companies">) {
	return ctx.db
		.query("billingAddresses")
		.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
		.collect();
}

async function findOrInsertAddress(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	{ address, email }: Address,
): Promise<Id<"billingAddresses">> {
	const key = addressKey({ address, email });
	const known = (await billingAddressesOf(ctx, companyId)).find((row) => addressKey(row) === key);
	return (
		known?._id ??
		(await ctx.db.insert("billingAddresses", {
			companyId,
			address: address.trim(),
			email: email.trim(),
		}))
	);
}

export async function linkBilling(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	billing: Billing,
): Promise<Billing> {
	const { address, email, ...rest } = billing;
	if (rest.addressId || !address || !email) return billing;
	return { ...rest, addressId: await findOrInsertAddress(ctx, companyId, { address, email }) };
}

export async function resolveBilling(
	ctx: QueryCtx,
	{ addressId, address, email, reference, details }: Billing,
) {
	const saved = addressId ? await withDeleted(ctx).get(addressId) : null;
	return {
		address: saved?.address ?? address ?? details,
		email: saved?.email ?? email,
		reference,
	};
}

export async function requireBillingAddress(
	ctx: QueryCtx,
	companyId: Id<"companies"> | undefined,
	addressId: string,
): Promise<Id<"billingAddresses">> {
	const id = ctx.db.normalizeId("billingAddresses", addressId);
	const saved = id ? await ctx.db.get(id) : null;
	if (!saved || saved.companyId !== companyId) {
		throw new ConvexError("Fakturaadressen finnes ikke lenger. Velg en annen.");
	}
	return saved._id;
}

export const list = query({
	args: { companyId: v.id("companies") },
	returns: v.array(addressRow),
	handler: async (ctx, { companyId }) => {
		await requireRole(ctx, internalRoles);
		return (await billingAddressesOf(ctx, companyId)).map(({ _id, address, email }) => ({
			_id,
			address,
			email,
		}));
	},
});

export const listMasked = query({
	args: { companyId: v.id("companies") },
	returns: v.array(addressRow),
	handler: async (ctx, { companyId }) =>
		(await billingAddressesOf(ctx, companyId)).map(({ _id, address, email }) => ({
			_id,
			address,
			email: maskEmail(email),
		})),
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
		const addresses = await billingAddressesOf(ctx, companyId);
		if (addressId && !addresses.some(({ _id }) => _id === addressId)) {
			throw new ConvexError("Fant ikke fakturaadressen.");
		}
		const key = addressKey(fields);
		if (addresses.some((row) => row._id !== addressId && addressKey(row) === key)) {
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

export const copyBilling = migrations.define({
	table: "companies",
	batchSize: 10,
	migrateOne: async (ctx, { _id, billing, deletedAt }) => {
		if (deletedAt !== undefined) return;
		const visible = { ...ctx, db: hideDeletedFromWriter(ctx.db) };
		const orders = await visible.db
			.query("jobListingOrders")
			.withIndex("by_companyId", (q) => q.eq("companyId", _id))
			.collect();
		const used = orders
			.filter(({ status }) => status === "published")
			.map((order) => order.billing);
		for (const known of [billing, ...used]) {
			if (known) await findOrInsertAddress(visible, _id, known);
		}
	},
});

export const copyAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runOne(ctx, internal.companies.billingAddresses.copyBilling);
		return null;
	},
});
