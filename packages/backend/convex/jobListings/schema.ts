import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../deletions/fields";
import { soldProductFields } from "../products/schema";

export const listingFields = {
	title: v.string(),
	type: v.string(),
	teaser: v.string(),
	description: v.string(),
	applicationUrl: v.string(),
	published: v.boolean(),
	company: v.id("companies"),
	deadline: v.number(),
};

export const jobListingsSchema = {
	jobListings: defineTable({
		...listingFields,
		publishedAt: v.optional(v.number()),
		orderId: v.optional(v.id("jobListingOrders")),
		orderTotalOre: v.optional(v.number()),
		contactIds: v.array(v.id("companyContacts")),
		importKey: v.optional(v.string()),
		...soldProductFields,
		...softDeleteFields,
	})
		.index("by_company", ["company"])
		.index("by_importKey", ["importKey"])
		.index("by_deadline", ["deadline"])
		.index("by_deadlineAndType", ["type", "deadline"])
		.index("by_deadlineAndPublished", ["published", "deadline"]),
};
