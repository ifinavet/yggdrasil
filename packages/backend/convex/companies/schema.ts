import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../deletions/fields";

export const savedBilling = v.object({
	addressId: v.optional(v.id("billingAddresses")),
	reference: v.optional(v.string()),
	ehfInvoice: v.optional(v.boolean()),
});

export const billingFields = savedBilling.extend({
	address: v.optional(v.string()),
	email: v.optional(v.string()),
});

export const companyProfile = v.object({
	displayName: v.string(),
	description: v.string(),
	logo: v.id("_storage"),
});

export const companyChanges = companyProfile.partial();

export const newCompany = companyProfile.extend({
	orgNumber: v.string(),
	registryName: v.string(),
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
		importKey: v.optional(v.string()),
		...softDeleteFields,
	})
		.index("by_orgNumber", ["orgNumber"])
		.index("by_name", ["name"])
		.index("by_importKey", ["importKey"])
		.searchIndex("search_name", {
			searchField: "name",
		}),

	companyContacts: defineTable({
		companyId: v.id("companies"),
		name: v.string(),
		email: v.optional(v.string()),
		phone: v.optional(v.string()),
		...softDeleteFields,
	})
		.index("by_companyId", ["companyId"])
		.index("by_email", ["email"]),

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
