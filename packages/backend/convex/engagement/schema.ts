import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";
import { registrationStatusValidator } from "../events/schema";

export const REGISTRATION_CHANGES = [
	"registered",
	"waitlisted",
	"offered",
	"accepted",
	"expired",
	"unregistered",
	"cleared",
] as const;

export const ALERT_RULES = ["unregisterWave", "noRegistrations"] as const;
export const RETIRED_ALERT_RULES = ["behindPace"] as const;

export const registrationChange = v.union(
	...REGISTRATION_CHANGES.map((change) => v.literal(change)),
);
export const alertRule = v.union(...ALERT_RULES.map((rule) => v.literal(rule)));
const storedAlertRule = v.union(
	...[...ALERT_RULES, ...RETIRED_ALERT_RULES].map((rule) => v.literal(rule)),
);

export type RegistrationChange = Infer<typeof registrationChange>;
export type AlertRule = Infer<typeof alertRule>;

export function isActiveRule(rule: string): rule is AlertRule {
	return (ALERT_RULES as readonly string[]).includes(rule);
}

export const eventNumberFields = {
	eventId: v.id("events"),
	eventStart: v.number(),
	participationLimit: v.number(),
	changedAt: v.number(),
	registered: v.number(),
	waitlist: v.number(),
	pending: v.number(),
	attendanceRecorded: v.boolean(),
	showedUp: v.number(),
	noShows: v.number(),
	filledAt: v.union(v.number(), v.null()),
	lateUnregistrations: v.number(),
	registrants: v.array(v.id("users")),
};

export const engagementSchema = {
	registrationLog: defineTable({
		eventId: v.id("events"),
		userId: v.id("users"),
		change: registrationChange,
		fromStatus: v.optional(registrationStatusValidator),
		at: v.number(),
	})
		.index("by_eventId_and_at", ["eventId", "at"])
		.index("by_eventId_and_userId", ["eventId", "userId"])
		.index("by_userId_and_at", ["userId", "at"])
		.index("by_at", ["at"]),

	eventStats: defineTable(eventNumberFields)
		.index("by_eventId", ["eventId"])
		.index("by_eventStart", ["eventStart"]),

	eventInsight: defineTable({
		eventId: v.id("events"),
		eventStart: v.number(),
		fullyRecorded: v.boolean(),
		lead: v.array(v.number()),
		gotSeat: v.array(v.number()),
		reminder: v.object({
			group: v.number(),
			held: v.number(),
			kept: v.number(),
			attended: v.number(),
		}),
		attendedUsers: v.array(v.id("users")),
		noShowUsers: v.array(v.id("users")),
	})
		.index("by_eventId", ["eventId"])
		.index("by_eventStart", ["eventStart"]),

	eventCheckpoints: defineTable({ ...eventNumberFields, cutoff: v.number() })
		.index("by_eventId_and_cutoff", ["eventId", "cutoff"])
		.index("by_cutoff", ["cutoff"]),

	eventCurves: defineTable({
		eventId: v.id("events"),
		eventStart: v.number(),
		registrationOpens: v.number(),
		participationLimit: v.number(),
		remindersEnabled: v.optional(v.boolean()),
		reminderTimes: v.object({ week: v.optional(v.number()), twoDays: v.optional(v.number()) }),
		curve: v.union(v.array(v.number()), v.null()),
	}).index("by_eventId", ["eventId"]),

	curveBackfill: defineTable({
		done: v.boolean(),
	}),

	statsSweep: defineTable({
		cursor: v.union(v.string(), v.null()),
	}),

	unregistrationImports: defineTable({
		state: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
		attempts: v.number(),
		revision: v.optional(v.number()),
		imported: v.optional(v.number()),
		error: v.optional(v.string()),
	}),

	engagementAlerts: defineTable({
		eventId: v.id("events"),
		rule: storedAlertRule,
		summary: v.string(),
		detail: v.optional(v.string()),
		triggeredAt: v.number(),
		dismissedAt: v.optional(v.number()),
	})
		.index("by_eventId_and_rule", ["eventId", "rule"])
		.index("by_dismissedAt_and_triggeredAt", ["dismissedAt", "triggeredAt"]),
};
