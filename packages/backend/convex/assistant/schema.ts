import { defineTable } from "convex/server";
import { v } from "convex/values";
import { literalUnion } from "../lib/validators";
import { AREA_KEYS } from "./scope";

export const area = literalUnion(AREA_KEYS);

export const fileFields = {
	driveId: v.string(),
	area,
	title: v.string(),
	path: v.string(),
	url: v.string(),
	mimeType: v.string(),
	modifiedAt: v.number(),
};

export const sourceFields = { title: v.string(), url: v.string(), detail: v.string() };

export const answerFields = { text: v.string(), sources: v.array(v.object(sourceFields)) };

export const progressFields = {
	step: literalUnion(["searching", "reading", "checking", "deciding"]),
	title: v.optional(v.string()),
	draft: v.optional(v.object(answerFields)),
};

export const assistantSchema = {
	assistantDocuments: defineTable({
		...fileFields,
		meetingDate: v.optional(v.string()),
		readVersion: v.optional(v.number()),
		hasText: v.optional(v.boolean()),
	})
		.index("by_area_and_modifiedAt", ["area", "modifiedAt"])
		.index("by_driveId", ["driveId"]),

	assistantTexts: defineTable({
		documentId: v.id("assistantDocuments"),
		area,
		content: v.string(),
	})
		.index("by_documentId", ["documentId"])
		.searchIndex("search_content", { searchField: "content", filterFields: ["area"] }),

	assistantProgress: defineTable({
		userId: v.id("users"),
		questionId: v.string(),
		...progressFields,
	}).index("by_userId", ["userId"]),

	assistantSyncs: defineTable({ checkedAt: v.number() }),
};
