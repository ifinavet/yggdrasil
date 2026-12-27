import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../deletions/fields";

export const companyBilling = v.object({
	address: v.string(),
	email: v.string(),
	reference: v.string(),
});

export const billingFields = v.object({
	addressId: v.optional(v.id("billingAddresses")),
	address: v.optional(v.string()),
	email: v.optional(v.string()),
	details: v.optional(v.string()),
	reference: v.optional(v.string()),
	ehfInvoice: v.optional(v.boolean()),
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
					confirmation: v.optional(
						v.object({
							basis: v.string(),
							confirmedBy: v.id("users"),
							confirmedAt: v.number(),
						}),
					),
				}),
			),
		),
		excludedFromRevenue: v.optional(v.boolean()),
		logo: v.id("companyLogos"),
		registryName: v.optional(v.string()),
		billing: v.optional(companyBilling),
		...softDeleteFields,
	})
		.index("by_orgNumber", ["orgNumber"])
		.index("by_name", ["name"])
		.searchIndex("search_name", {
			searchField: "name",
		}),

	companyContacts: defineTable({
		companyId: v.id("companies"),
		name: v.string(),
		email: v.optional(v.string()),
		phone: v.optional(v.string()),
		...softDeleteFields,
	}).index("by_companyId", ["companyId"]),

	billingAddresses: defineTable({
		companyId: v.optional(v.id("companies")),
		address: v.string(),
		email: v.string(),
		...softDeleteFields,
	}).index("by_companyId", ["companyId"]),

	companyLogos: defineTable({
		name: v.string(),
		image: v.id("_storage"),
	}).index("by_image", ["image"]),
};
