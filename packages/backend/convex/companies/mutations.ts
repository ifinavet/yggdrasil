import { BIFROST_LOCAL_URL, BIFROST_URL } from "@workspace/shared/constants";
import { sponsorStartSchema } from "@workspace/shared/organization/sponsor-start";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { osloDateTimeToEpoch } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { paginator } from "convex-helpers/server/pagination";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { isLocalDevelopment } from "../auth/local";
import { softDelete } from "../deletions/softDelete";
import { internalMutation, type MutationCtx, mutation } from "../functions";
import schema from "../schema";
import { syncEventInvoice } from "../semesterPlanning/events";
import { findApplicationForEvent } from "../semesterPlanning/planEvents/helper";
import { requireLogo } from "./helper";
import { confirmSponsorPeriod, endSponsorPeriod, startSponsorPeriod } from "./sponsorship";

/**
 * Generates a temporary upload URL for storing a company logo in Convex storage.
 *
 * @throws - An error if the mutation is tried to be called without the user being authenticated.
 * @returns {string} - A temporary upload URL for the logo file.
 */
export const generateUploadUrl = mutation({
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);

		const uploadUrl = await ctx.storage.generateUploadUrl();

		return uploadUrl;
	},
});

/**
 * Creates a new company logo record from an uploaded storage file.
 *
 * @param {Id<"_storage">} id - The file id for the uploaded logo in Convex storage.
 * @param {string} name - The name to store for the uploaded company logo.
 *
 * @throws - An error if the mutation is tried to be called without the user being authenticated.
 * @returns {Id<"companyLogos">} - The id of the created company logo document.
 */
export const uploadCompanyLogo = mutation({
	args: {
		id: v.id("_storage"),
		name: v.string(),
	},
	handler: async (ctx, { id, name }) => {
		await requireRole(ctx, adminRoles);

		const logoId = await ctx.db.insert("companyLogos", {
			name,
			image: await requireLogo(ctx, id),
		});

		return logoId;
	},
});

/**
 * Creates a company linked to an existing logo.
 *
 * @param {number} orgNumber - The organization number for the company.
 * @param {string} name - The company name.
 * @param {string} description - The company description.
 * @param {Id<"companyLogos">} logo - The id of the company logo document.
 *
 * @throws - An error if the mutation is tried to be called without the user being authenticated.
 * @returns {null} - Returns null when the company is created successfully.
 */
export const create = mutation({
	args: {
		orgNumber: v.number(),
		name: v.string(),
		description: v.string(),
		logo: v.id("companyLogos"),
	},
	handler: async (ctx, { orgNumber, name, description, logo }) => {
		await requireRole(ctx, adminRoles);

		await ctx.db.insert("companies", {
			orgNumber,
			name,
			description,
			logo,
			mainSponsor: false,
		});
	},
});

/**
 * Updates an existing company and replaces its core profile fields.
 *
 * @param {Id<"companies">} id - The id of the company to update.
 * @param {number} orgNumber - The updated organization number.
 * @param {string} name - The updated company name.
 * @param {string} description - The updated company description.
 * @param {Id<"companyLogos">} logo - The updated company logo id.
 *
 * @throws - An error if the mutation is tried to be called without the user being authenticated.
 * @returns {null} - Returns null when the company is updated successfully.
 */
export const update = mutation({
	args: {
		id: v.id("companies"),
		orgNumber: v.number(),
		name: v.string(),
		description: v.string(),
		logo: v.id("companyLogos"),
	},
	handler: async (ctx, { id, orgNumber, name, description, logo }) => {
		await requireRole(ctx, adminRoles);

		await ctx.db.patch(id, {
			orgNumber,
			name,
			description,
			logo,
		});
	},
});

async function syncSponsorInvoices(
	ctx: MutationCtx,
	companyId: Id<"companies">,
	from: number,
	cursor: string | null = null,
): Promise<void> {
	const events = await paginator(ctx.db, schema)
		.query("events")
		.withIndex("by_hostingCompany_and_eventStart", (q) =>
			q.eq("hostingCompany", companyId).gte("eventStart", from),
		)
		.paginate({ cursor, numItems: 50 });
	for (const event of events.page) {
		const application = await findApplicationForEvent(ctx, event._id);
		if (application?.status !== "confirmed") continue;
		await syncEventInvoice(ctx, application, companyId, event.eventStart);
	}
	if (!events.isDone) {
		await ctx.scheduler.runAfter(0, internal.companies.mutations.resumeSponsorInvoices, {
			companyId,
			from,
			cursor: events.continueCursor,
		});
	}
}

export const resumeSponsorInvoices = internalMutation({
	args: {
		companyId: v.id("companies"),
		from: v.number(),
		cursor: v.string(),
	},
	handler: async (ctx, { companyId, from, cursor }) => {
		await syncSponsorInvoices(ctx, companyId, from, cursor);
	},
});

export const confirmSponsorStart = mutation({
	args: { companyId: v.id("companies"), startDate: v.string(), basis: v.string() },
	returns: v.null(),
	handler: async (ctx, { companyId, ...input }) => {
		const user = await requireRole(ctx, adminRoles);
		const parsed = sponsorStartSchema.safeParse(input);
		if (!parsed.success)
			throw new ConvexError(parsed.error.issues[0]?.message ?? "Ugyldig startdato.");
		const { startDate, basis } = parsed.data;
		const company = await ctx.db.get(companyId);
		if (!company) throw new ConvexError("Fant ikke bedriften.");
		const from = osloDateTimeToEpoch(startDate, "00:00");
		const sponsorPeriods = confirmSponsorPeriod(company, from, {
			basis,
			confirmedBy: user._id,
			confirmedAt: Date.now(),
		});
		if (!sponsorPeriods) {
			throw new ConvexError("Startdatoen er allerede bekreftet eller er for sen.");
		}
		await ctx.db.patch(companyId, { sponsorPeriods });
		await syncSponsorInvoices(ctx, companyId, 0);
		return null;
	},
});

/**
 * Switches the main sponsor flag to the provided company.
 *
 * @param {Id<"companies">} companyId - The company id that should become the main sponsor.
 *
 * @throws - An error if the mutation is tried to be called without the user being authenticated.
 * @returns {null} - Returns null when the main sponsor is updated successfully.
 */
export const updateMainSponsor = mutation({
	args: {
		companyId: v.id("companies"),
	},
	handler: async (ctx, { companyId: id }) => {
		await requireRole(ctx, adminRoles);

		const company = await ctx.db.get(id);
		if (!company) throw new ConvexError("Fant ikke bedriften.");
		// Unset previous main sponsor
		const previousMainSponsor = await ctx.db
			.query("companies")
			.filter((q) => q.eq(q.field("mainSponsor"), true))
			.first();
		const now = Date.now();
		const { from, sponsorPeriods } = startSponsorPeriod(company, now);
		if (previousMainSponsor?._id === id) {
			await ctx.db.patch(id, { sponsorPeriods });
			await syncSponsorInvoices(ctx, id, from);
			return;
		}

		if (previousMainSponsor) {
			await ctx.db.patch(previousMainSponsor._id, {
				mainSponsor: false,
				sponsorPeriods: endSponsorPeriod(previousMainSponsor, now),
			});
		}

		// Set new main sponsor
		await ctx.db.patch(id, { mainSponsor: true, sponsorPeriods });
		if (previousMainSponsor) await syncSponsorInvoices(ctx, previousMainSponsor._id, now);
		await syncSponsorInvoices(ctx, id, from);
		const origin = isLocalDevelopment() ? BIFROST_LOCAL_URL : BIFROST_URL;
		const name = company.name
			.replaceAll("&", "&amp;")
			.replaceAll("<", "&lt;")
			.replaceAll(">", "&gt;");
		await ctx.scheduler.runAfter(0, internal.iam.notifications.sendMessage, {
			channel: SYSTEM_ALERTS_CHANNEL,
			clientMsgId: `main-sponsor-${id}-${Date.now()}`,
			text: [
				"🎉🥳💸💰 *Ny hovedsponsor!*",
				`*Bedrift:* ${name}`,
				`<${origin}/companies/${id}|Åpne bedriftsprofilen>`,
			].join("\n"),
		});
	},
});

/**
 * Soft deletes a company by id.
 *
 * @param {Id<"companies">} id - The id of the company to delete.
 *
 * @throws - An error if the caller is not an admin, or the company does not exist.
 * @returns {DeletionReceipt} - What the client needs to undo the deletion.
 */
export const remove = mutation({
	args: {
		id: v.id("companies"),
	},
	handler: async (ctx, { id }) => {
		const user = await requireRole(ctx, adminRoles);
		const company = await ctx.db.get(id);
		if (!company) throw new ConvexError("Fant ikke bedriften.");
		return await softDelete(ctx, {
			kind: "company",
			actor: user._id,
			rows: { companies: [company] },
		});
	},
});
