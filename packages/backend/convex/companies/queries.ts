import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internalQuery, query } from "../functions";
import {
	attachLogoUrl,
	findCompanyByOrgNumber,
	pickPublicFields,
	requireImageUrl,
	requireLogoUrl,
} from "./helper";

export const getAllPaged = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const companies = await ctx.db.query("companies").paginate(paginationOpts);
		const page = await Promise.all(companies.page.map((company) => attachLogoUrl(ctx, company)));
		return { ...companies, page };
	},
});

export const getAll = query({
	handler: async (ctx) => {
		const companies = await ctx.db.query("companies").collect();
		return companies.map(pickPublicFields);
	},
});

export const getAllWithLogoUrl = query({
	handler: async (ctx) => {
		const companies = await ctx.db.query("companies").collect();
		return Promise.all(companies.map((company) => attachLogoUrl(ctx, company)));
	},
});

const PICKER_LIMIT = 500;

export const pickerOption = v.object({
	_id: v.id("companies"),
	name: v.string(),
	orgNumber: v.number(),
});

export const pickerOptions = query({
	args: {},
	returns: v.array(pickerOption),
	handler: async (ctx) => {
		const rows = await ctx.db.query("companies").withIndex("by_name").take(PICKER_LIMIT);
		return rows
			.map(({ _id, name, orgNumber }) => ({ _id, name, orgNumber }))
			.sort((a, b) => a.name.localeCompare(b.name, "nb"));
	},
});

export const registeredOptions = internalQuery({
	args: { orgNumbers: v.array(v.string()) },
	returns: v.array(pickerOption),
	handler: async (ctx, { orgNumbers }) => {
		const companies = await Promise.all(
			orgNumbers.map((orgNumber) => findCompanyByOrgNumber(ctx, Number(orgNumber))),
		);
		return companies
			.filter((company) => company !== null)
			.map(({ _id, name, orgNumber }) => ({ _id, name, orgNumber }));
	},
});

export const getMainSponsor = query({
	handler: async (ctx) => {
		const mainSponsor = await ctx.db
			.query("companies")
			.filter((q) => q.eq(q.field("mainSponsor"), true))
			.first();

		if (!mainSponsor) return null;

		return { ...pickPublicFields(mainSponsor), imageUrl: await requireLogoUrl(ctx, mainSponsor) };
	},
});

export const getById = query({
	args: {
		id: v.id("companies"),
	},
	handler: async (ctx, { id }) => {
		const company = await ctx.db.get(id);
		if (!company) {
			throw new Error(`Company with ID ${id} not found`);
		}

		return { ...pickPublicFields(company), imageUrl: await requireLogoUrl(ctx, company) };
	},
});

export const searchByName = query({
	args: {
		searchQuery: v.string(),
	},
	handler: async (ctx, { searchQuery }) => {
		const companies = await ctx.db
			.query("companies")
			.withSearchIndex("search_name", (q) => q.search("name", searchQuery))
			.take(10);
		return companies.map(pickPublicFields);
	},
});

export const getCompanyLogosPaged = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, { paginationOpts }) => {
		const logos = await ctx.db.query("companyLogos").paginate(paginationOpts);

		const logosWithImages = await Promise.all(
			logos.page.map(async (logo) => ({ ...logo, imageUrl: await requireImageUrl(ctx, logo) })),
		);

		return {
			...logos,
			page: logosWithImages,
		};
	},
});

export const getCompanyLogoById = query({
	args: {
		id: v.optional(v.id("companyLogos")),
	},
	handler: async (ctx, { id }) => {
		if (!id) {
			return null;
		}

		const logo = await ctx.db.get(id);
		if (!logo) {
			throw new Error(`Company logo with ID ${id} not found`);
		}

		return { ...logo, imageUrl: await requireImageUrl(ctx, logo) };
	},
});
