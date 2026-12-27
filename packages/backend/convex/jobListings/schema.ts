import { defineTable } from "convex/server";
import { v } from "convex/values";
import { softDeleteFields } from "../deletions/fields";
import { soldProductFields } from "../products/schema";

export const jobListingsSchema = {
	jobListings: defineTable({
		title: v.string(),
		type: v.string(),
		teaser: v.string(),
		description: v.string(),
		applicationUrl: v.string(),
		published: v.boolean(),
		company: v.id("companies"),
		deadline: v.number(),
		publishedAt: v.optional(v.number()),
		orderId: v.optional(v.id("jobListingOrders")),
		orderTotalOre: v.optional(v.number()),
		contactIds: v.optional(v.array(v.id("companyContacts"))),
		...soldProductFields,
		...softDeleteFields,
	})
		.index("by_company", ["company"])
		.index("by_deadline", ["deadline"])
		.index("by_deadlineAndType", ["type", "deadline"])
		.index("by_deadlineAndPublished", ["published", "deadline"]),

	jobListingContacts: defineTable({
		listingId: v.id("jobListings"),
		name: v.string(),
		email: v.optional(v.string()),
		phone: v.optional(v.string()),
		...softDeleteFields,
	}).index("by_listingId", ["listingId"]),
};
