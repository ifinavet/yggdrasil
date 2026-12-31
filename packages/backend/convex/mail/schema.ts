import { defineTable } from "convex/server";
import { v } from "convex/values";
import { EMAIL_DELIVERY_STATUSES } from "../lib/emailDelivery";
import { buildLiteralUnion } from "../lib/validators";

export const messageFields = {
	from: v.string(),
	replyTo: v.array(v.string()),
	to: v.array(v.string()),
	cc: v.array(v.string()),
	bcc: v.array(v.string()),
	subject: v.string(),
	text: v.string(),
};

const approval = v.object({
	userId: v.id("users"),
	approvedAt: v.number(),
	version: v.number(),
});

export const mailSchema = {
	emailDrafts: defineTable({
		...messageFields,
		userId: v.id("users"),
		version: v.number(),
		copyTo: v.optional(v.string()),
		approval: v.optional(approval),
		sentEmailId: v.optional(v.id("emails")),
	}),

	emails: defineTable({
		...messageFields,
		providerId: v.string(),
		status: buildLiteralUnion(EMAIL_DELIVERY_STATUSES),
		audience: buildLiteralUnion(["internals", "sender"]),
		sentBy: v.optional(v.id("users")),
		approval: v.optional(approval),
	})
		.index("by_providerId", ["providerId"])
		.index("by_status", ["status"])
		.index("by_audience", ["audience"])
		.index("by_sentBy", ["sentBy"]),

	emailRecipients: defineTable({
		emailId: v.id("emails"),
		address: v.string(),
		companyId: v.optional(v.id("companies")),
		contactId: v.optional(v.id("companyContacts")),
	})
		.index("by_emailId", ["emailId"])
		.index("by_address", ["address"])
		.index("by_companyId", ["companyId"]),
};
