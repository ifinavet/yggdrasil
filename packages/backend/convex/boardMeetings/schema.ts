import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

const linkedItem = v.object({ id: v.string(), name: v.string() });

export const settingsFields = {
	firstDate: v.string(),
	lastDate: v.string(),
	intervalWeeks: v.union(v.literal(1), v.literal(2), v.literal(4)),
	time: v.string(),
	room: v.string(),
	noticeDays: v.union(v.literal(3), v.literal(7), v.literal(14)),
	channel: linkedItem,
	template: linkedItem,
};

const secretaryOverride = v.object({ userId: v.id("users"), included: v.boolean() });

export const planFields = {
	date: v.string(),
	time: v.string(),
	room: v.string(),
	cancelled: v.optional(v.boolean()),
	secretary: v.optional(v.id("users")),
};

export const planValidator = v.object(planFields);

const person = v.union(v.object({ userId: v.id("users") }), v.object({ name: v.string() }));

export type Person = Infer<typeof person>;

export const archiveFields = {
	date: v.string(),
	docId: v.string(),
	secretaries: v.optional(v.array(person)),
	chairs: v.optional(v.array(person)),
	name: v.optional(v.string()),
};

export const boardMeetingsSchema = {
	boardMeetingArchive: defineTable({
		...archiveFields,
		secretary: v.optional(v.string()),
		chair: v.optional(v.string()),
	}).index("by_date", ["date"]),

	boardMeetingSettings: defineTable({
		...settingsFields,
		secretaryOverrides: v.optional(v.array(secretaryOverride)),
	}),

	boardMeetings: defineTable({
		...planFields,
		slot: v.optional(v.string()),
		previous: v.optional(planValidator),
		announceAfter: v.optional(v.number()),
		announced: v.optional(planValidator),
		announcedAt: v.optional(v.number()),
		channelId: v.optional(v.string()),
		docId: v.optional(v.string()),
		chair: v.optional(v.id("users")),
		revision: v.optional(v.number()),
		leaseUntil: v.optional(v.number()),
		lastError: v.optional(v.string()),
	}).index("by_date", ["date"]),
};
