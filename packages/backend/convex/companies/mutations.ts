import { sponsorStartSchema } from "@workspace/shared/organization/sponsor-start";
import { SYSTEM_ALERTS_CHANNEL } from "@workspace/shared/slack/channels";
import { convertOsloDateTime } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { paginator } from "convex-helpers/server/pagination";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { adminRoles, requireRole } from "../auth/accessRights";
import { softDelete } from "../deletions/softDelete";
import { internalMutation, type MutationCtx, mutation } from "../functions";
import { getBifrostOrigin } from "../lib/origins";
import schema from "../schema";
import { syncEventInvoice } from "../semesterPlanning/events";
import { findApplicationForEvent } from "../semesterPlanning/planEvents/helper";
import { linkApplications } from "./applications";
import { listBillingAddresses } from "./billingAddresses";
import { listContacts } from "./contacts";
import { findCompanyByOrgNumber, requireLogo } from "./helper";
import { confirmSponsorPeriod, endSponsorPeriod, startSponsorPeriod } from "./sponsorship";

export const generateUploadUrl = mutation({
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);

		const uploadUrl = await ctx.storage.generateUploadUrl();

		return uploadUrl;
	},
});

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

export const create = mutation({
	args: {
		orgNumber: v.number(),
		name: v.string(),
		description: v.string(),
		logo: v.id("companyLogos"),
	},
	handler: async (ctx, { orgNumber, name, description, logo }) => {
		await requireRole(ctx, adminRoles);
		const registered = await findCompanyByOrgNumber(ctx, orgNumber);
		if (registered) {
			throw new ConvexError(
				`${registered.name} er allerede registrert med samme organisasjonsnummer.`,
			);
		}

		const companyId = await ctx.db.insert("companies", {
			orgNumber,
			name,
			description,
			logo,
			mainSponsor: false,
		});
		await linkApplications(ctx, { _id: companyId, orgNumber });
	},
});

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
		await linkApplications(ctx, { _id: id, orgNumber });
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
		const from = convertOsloDateTime(startDate, "00:00");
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

export const updateMainSponsor = mutation({
	args: {
		companyId: v.id("companies"),
	},
	handler: async (ctx, { companyId: id }) => {
		await requireRole(ctx, adminRoles);

		const company = await ctx.db.get(id);
		if (!company) throw new ConvexError("Fant ikke bedriften.");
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

		await ctx.db.patch(id, { mainSponsor: true, sponsorPeriods });
		if (previousMainSponsor) await syncSponsorInvoices(ctx, previousMainSponsor._id, now);
		await syncSponsorInvoices(ctx, id, from);
		const origin = getBifrostOrigin();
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
			rows: {
				companies: [company],
				companyContacts: await listContacts(ctx, id),
				billingAddresses: await listBillingAddresses(ctx, id),
			},
		});
	},
});
