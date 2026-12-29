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
	step: literalUnion(["searching", "browsing", "reading", "checking", "deciding"]),
	title: v.optional(v.string()),
	draft: v.optional(v.object(answerFields)),
};

export const assistantSchema = {
	assistantDocuments: defineTable({
		...fileFields,
		meetingDate: v.optional(v.string()),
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
		stopped: v.optional(v.boolean()),
		...progressFields,
	}).index("by_userId_and_questionId", ["userId", "questionId"]),

	assistantConversations: defineTable({
		userId: v.id("users"),
		title: v.string(),
		updatedAt: v.number(),
	})
		.index("by_userId", ["userId"])
		.index("by_userId_and_updatedAt", ["userId", "updatedAt"])
		.index("by_updatedAt", ["updatedAt"]),

	assistantTurns: defineTable({
		conversationId: v.id("assistantConversations"),
		question: v.string(),
		answer: v.object(answerFields),
	}).index("by_conversationId", ["conversationId"]),
};
