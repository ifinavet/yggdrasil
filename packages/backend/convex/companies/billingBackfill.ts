import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { requireRole, superAdminRoles } from "../auth/accessRights";
import { hideDeletedFromWriter } from "../deletions/database";
import { type MutationCtx, mutation } from "../functions";
import type { CompanyChangesDoc } from "../jobListingOrders/schema";
import { migrations } from "../migrations";
import { type Address, findOrInsertAddress, typedAddress } from "./billingAddresses";
import type { billingFields } from "./schema";

const BATCH = 10;

async function saveTyped(ctx: MutationCtx, companyId: Id<"companies"> | undefined, typed: Address) {
	if (!typed.address && !typed.email) return;
	return companyId
		? await findOrInsertAddress(ctx, companyId, typed)
		: await ctx.db.insert("billingAddresses", typed);
}

async function moveBilling(
	db: MutationCtx["db"],
	ctx: Omit<MutationCtx, "db">,
	companyId: Id<"companies"> | undefined,
	{ addressId: linked, reference, ehfInvoice, ...text }: Infer<typeof billingFields>,
) {
	if (Object.values(text).every((value) => value === undefined)) return;
	const typed = typedAddress(text);
	const addressId = linked ?? (await saveTyped({ ...ctx, db }, companyId, typed));
	return { billing: { addressId, reference, ehfInvoice } };
}

export const moveOrders = migrations.define({
	table: "jobListingOrders",
	batchSize: BATCH,
	migrateOne: async (ctx, { companyId, billing, companyChanges, status }) => {
		const company = companyId ? await ctx.db.get(companyId) : null;
		const moved = await moveBilling(
			hideDeletedFromWriter(ctx.db),
			ctx,
			status === "published" ? companyId : undefined,
			billing ?? company?.billing ?? {},
		);
		return {
			...moved,
			...(companyChanges?.billing ? { companyChanges: withoutBilling(companyChanges) } : {}),
		};
	},
});

export const moveApplications = migrations.define({
	table: "companyApplications",
	batchSize: BATCH,
	migrateOne: async (ctx, { eventId, billing }) => {
		const event = eventId ? await ctx.db.get(eventId) : null;
		return await moveBilling(hideDeletedFromWriter(ctx.db), ctx, event?.hostingCompany, billing);
	},
});

export const movePending = migrations.define({
	table: "pendingCompanyApplications",
	migrateOne: (_ctx, { form }) => {
		const { details, ...billing } = form.billing;
		if (details === undefined) return;
		return { form: { ...form, billing: { ...billing, address: billing.address ?? details } } };
	},
});

export const moveCompanies = migrations.define({
	table: "companies",
	batchSize: BATCH,
	migrateOne: async (ctx, { _id, billing }) => {
		if (!billing) return;
		await findOrInsertAddress({ ...ctx, db: hideDeletedFromWriter(ctx.db) }, _id, billing);
		return { billing: undefined };
	},
});

function withoutBilling({ billing: _billing, ...changes }: CompanyChangesDoc) {
	return changes;
}

export const dropRequests = migrations.define({
	table: "companyUpdateRequests",
	migrateOne: (_ctx, { changes, previous }) => {
		if (!changes.billing && !previous.billing) return;
		return { changes: withoutBilling(changes), previous: withoutBilling(previous) };
	},
});

export const runAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const { billingBackfill } = internal.companies;
		await migrations.runSerially(ctx, [
			billingBackfill.moveOrders,
			billingBackfill.moveApplications,
			billingBackfill.movePending,
			billingBackfill.moveCompanies,
			billingBackfill.dropRequests,
		]);
		return null;
	},
});

export const moveAgain = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const { billingBackfill } = internal.companies;
		for (const migration of [billingBackfill.moveOrders, billingBackfill.moveApplications]) {
			await migrations.runOne(ctx, migration, { reset: true });
		}
		return null;
	},
});
