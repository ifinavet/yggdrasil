import { defineTable } from "convex/server";
import { v } from "convex/values";

export const companyBilling = v.object({
	address: v.string(),
	email: v.string(),
	reference: v.string(),
});

export const companiesSchema = {
	companies: defineTable({
		orgNumber: v.number(),
		name: v.string(),
		description: v.string(),
		mainSponsor: v.boolean(),
		sponsorPeriods: v.optional(
			v.array(
				v.object({
					from: v.number(),
					until: v.optional(v.number()),
					startUnknown: v.optional(v.boolean()),
				}),
			),
		),
		excludedFromRevenue: v.optional(v.boolean()),
		logo: v.id("companyLogos"),
		registryName: v.optional(v.string()),
		billing: v.optional(companyBilling),
	})
		.index("by_orgNumber", ["orgNumber"])
		.index("by_name", ["name"])
		.searchIndex("search_name", {
			searchField: "name",
		}),

	companyLogos: defineTable({
		name: v.string(),
		image: v.id("_storage"),
	}).index("by_image", ["image"]),
};
