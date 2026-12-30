import { ORGANIZER_ROLES, REGISTRATION_STATUSES } from "@workspace/shared/constants";
import { FOOD_ITEMS } from "@workspace/shared/events/food";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { pick } from "convex-helpers";
import type { Doc } from "../_generated/dataModel";
import { softDeleteFields } from "../deletions/fields";
import { buildLiteralUnion } from "../lib/validators";
import { soldProductFields } from "../products/schema";
import { REMINDER_KINDS } from "./reminders/schedule";

export const organizerRoleValidator = v.union(...ORGANIZER_ROLES.map((role) => v.literal(role)));
export const registrationStatusValidator = v.union(
	...REGISTRATION_STATUSES.map((status) => v.literal(status)),
);
export const attendanceStatusValidator = v.union(
	v.literal("confirmed"),
	v.literal("late"),
	v.literal("no_show"),
);

/**
 * Where an event's registration stands in time, for every event, published or external or not.
 * Kept on the event by scheduled jobs. Only events saved before the field existed lack it, and
 * those have passed, so a missing value means "closed".
 */
export const REGISTRATION_PHASES = ["upcoming", "open", "closed"] as const;
export type RegistrationPhase = (typeof REGISTRATION_PHASES)[number];

export const editableEventFields = {
	title: v.string(),
	teaser: v.string(),
	description: v.string(),
	eventStart: v.number(),
	registrationOpens: v.number(),
	participationLimit: v.number(),
	location: v.string(),
	foodItem: v.optional(v.id("foodItems")),
	language: v.string(),
	ageRestriction: v.string(),
	externalEvent: v.boolean(),
	externalUrl: v.optional(v.string()),
	hostingCompany: v.id("companies"),
	published: v.boolean(),
};

const EDITABLE_EVENT_KEYS = Object.keys(
	editableEventFields,
) as (keyof typeof editableEventFields)[];

export const getEditableEventFields = (event: Doc<"events">) => pick(event, EDITABLE_EVENT_KEYS);

export const TRACKED_EVENT_FIELDS = [
	"participationLimit",
	"eventStart",
	"registrationOpens",
] as const;

export const eventsSchema = {
	events: defineTable({
		...editableEventFields,
		feedbackEnabled: v.optional(v.boolean()),
		remindersEnabled: v.optional(v.boolean()),
		wasPublished: v.optional(v.boolean()),
		waitlistClearedAt: v.optional(v.number()),
		completedChecklistSteps: v.optional(v.array(v.string())),
		feedbackFormId: v.optional(v.id("feedbackForms")),
		semesterId: v.id("semesters"),
		slug: v.optional(v.string()),
		formId: v.optional(v.string()),
		registrationPhase: v.optional(buildLiteralUnion(REGISTRATION_PHASES)),
		...soldProductFields,
		...softDeleteFields,
	})
		.index("by_eventStart", ["eventStart"])
		.index("by_slug", ["slug"])
		.index("by_semesterId_and_eventStart", ["semesterId", "eventStart"])
		.index("by_hostingCompany_and_eventStart", ["hostingCompany", "eventStart"]),
	eventFieldChanges: defineTable({
		eventId: v.id("events"),
		field: buildLiteralUnion(TRACKED_EVENT_FIELDS),
		before: v.number(),
		after: v.number(),
		changedAt: v.number(),
		changedBy: v.optional(v.id("users")),
	}).index("by_eventId_and_field_and_changedAt", ["eventId", "field", "changedAt"]),
	eventRegistrationOpenNotices: defineTable({
		eventId: v.id("events"),
		registrationOpens: v.number(),
		sentAt: v.optional(v.number()),
		queuedAt: v.optional(v.number()),
	}).index("by_eventId_and_registrationOpens", ["eventId", "registrationOpens"]),

	foodItems: defineTable({
		name: v.string(),
		nameKey: v.string(),
		slug: v.optional(buildLiteralUnion(FOOD_ITEMS)),
	})
		.index("by_slug", ["slug"])
		.index("by_nameKey", ["nameKey"]),

	eventOrganizers: defineTable({
		eventId: v.id("events"),
		userId: v.id("users"),
		role: organizerRoleValidator,
		...softDeleteFields,
	})
		.index("by_eventId", ["eventId"])
		.index("by_eventId_and_userId", ["eventId", "userId"])
		.index("by_userId", ["userId"]),

	registrations: defineTable({
		eventId: v.id("events"),
		userId: v.id("users"),
		status: registrationStatusValidator,
		note: v.optional(v.string()),
		registrationTime: v.number(),
		attendanceStatus: v.optional(attendanceStatusValidator),
		attendanceTime: v.optional(v.number()),
		...softDeleteFields,
	})
		.index("by_eventId", ["eventId"])
		.index("by_eventIdAndRegistrationTime", ["eventId", "registrationTime"])
		.index("by_registrationTime", ["registrationTime"])
		.index("by_eventIdStatusAndRegistrationTime", ["eventId", "status", "registrationTime"])
		.index("by_userId", ["userId"])
		.index("by_userIdAndStatus", ["userId", "status"])
		.index("by_eventId_and_userId", ["eventId", "userId"])
		.index("by_eventId_and_deletedAt", ["eventId", "deletedAt"]),

	eventReminders: defineTable({
		eventId: v.id("events"),
		kind: buildLiteralUnion(REMINDER_KINDS),
		queuedAt: v.number(),
		approvedBy: v.optional(v.id("users")),
	}).index("by_eventId_and_kind", ["eventId", "kind"]),
	eventReminderInfo: defineTable({
		eventId: v.id("events"),
		text: v.string(),
		updatedAt: v.number(),
		updatedBy: v.id("users"),
	}).index("by_eventId", ["eventId"]),
	eventReminderDeliveries: defineTable({
		eventStart: v.number(),
		eventId: v.id("events"),
		kind: buildLiteralUnion(REMINDER_KINDS),
		userId: v.id("users"),
		emailId: v.string(),
		sent: v.boolean(),
		sentAt: v.optional(v.number()),
	})
		.index("by_emailId", ["emailId"])
		.index("by_eventId_and_kind_and_userId", ["eventId", "kind", "userId"])
		.index("by_eventId_and_kind_and_sentAt", ["eventId", "kind", "sentAt"]),
};
