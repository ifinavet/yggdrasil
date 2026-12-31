import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";
import { deletionReceipt } from "../deletions/softDelete";
import { buildLiteralUnion } from "../lib/validators";
import { AREA_KEYS } from "./scope";

export const area = buildLiteralUnion(AREA_KEYS);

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

export const toolCall = v.object({
	id: v.string(),
	name: v.string(),
	detail: v.optional(v.string()),
	links: v.optional(v.array(v.object({ title: v.string(), url: v.string() }))),
	hiddenLinks: v.optional(v.number()),
	outcome: v.optional(buildLiteralUnion(["empty", "failed"])),
	isRestricted: v.optional(v.boolean()),
});

export const chart = v.object({
	kind: buildLiteralUnion(["bar", "line", "grid"]),
	title: v.string(),
	unit: v.optional(v.string()),
	series: v.array(v.string()),
	points: v.array(v.object({ label: v.string(), values: v.array(v.union(v.number(), v.null())) })),
});

export type Chart = Infer<typeof chart>;

export const answerFields = {
	text: v.string(),
	sources: v.array(v.object(sourceFields)),
	proposals: v.optional(v.array(v.id("assistantProposals"))),
	toolCalls: v.optional(v.array(toolCall)),
	charts: v.optional(v.array(chart)),
};

export const savedAnswerFields = {
	conversationId: v.id("assistantConversations"),
	turnId: v.id("assistantTurns"),
	answer: v.object(answerFields),
};

export const attachedFile = { fileId: v.id("assistantFiles"), name: v.string() };

export const fileContentFields = {
	contentType: v.string(),
	text: v.optional(v.string()),
	storageId: v.optional(v.id("_storage")),
};

export const card = v.object({
	title: v.string(),
	changes: v.array(v.object({ label: v.string(), from: v.optional(v.string()), to: v.string() })),
	path: v.string(),
});

export const actionInput = v.record(v.string(), v.union(v.string(), v.number(), v.boolean()));

export const proposalState = {
	card,
	status: buildLiteralUnion(["open", "done", "cancelled", "superseded"]),
	isOutdated: v.optional(v.boolean()),
	cardVersion: v.optional(v.number()),
};

export const undoFields = {
	straffepilsId: v.optional(v.id("straffepils")),
	deletion: v.optional(deletionReceipt),
	meetingUndo: v.optional(
		v.object({
			meetingId: v.id("boardMeetings"),
			announceAfter: v.number(),
			undoUntil: v.number(),
		}),
	),
};

export const slackThreadKey = {
	channel: v.string(),
	threadTs: v.string(),
	slackUserId: v.string(),
};

export const slackFile = v.object({ name: v.string(), url: v.optional(v.string()) });

export const slackCard = v.object({
	proposalId: v.id("assistantProposals"),
	messageTs: v.string(),
});

export const progressFields = {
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
		words: v.optional(v.string()),
		wordsDueAt: v.optional(v.number()),
	})
		.index("by_documentId", ["documentId"])
		.index("by_words_and_wordsDueAt", ["words", "wordsDueAt"])
		.searchIndex("search_content", { searchField: "content", filterFields: ["area"] })
		.searchIndex("search_words", { searchField: "words", filterFields: ["area"] }),

	assistantProgress: defineTable({
		userId: v.id("users"),
		questionId: v.string(),
		stopped: v.optional(v.boolean()),
		error: v.optional(v.string()),
		turnId: v.optional(v.id("assistantTurns")),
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
		hasThread: v.optional(v.boolean()),
		fileIds: v.optional(v.array(v.id("assistantFiles"))),
	}).index("by_conversationId", ["conversationId"]),

	assistantFiles: defineTable({
		userId: v.id("users"),
		name: v.string(),
		isAttached: v.boolean(),
		...fileContentFields,
	})
		.index("by_userId", ["userId"])
		.index("by_storageId", ["storageId"])
		.index("by_isAttached", ["isAttached"]),

	assistantSuggestions: defineTable({
		userId: v.id("users"),
		questions: v.array(v.string()),
		earlierQuestions: v.array(v.string()),
		claimedAt: v.number(),
		writtenAt: v.optional(v.number()),
		writeDeadline: v.optional(v.number()),
	}).index("by_userId", ["userId"]),

	assistantReports: defineTable({
		turnId: v.id("assistantTurns"),
		comment: v.optional(v.string()),
		handledAt: v.optional(v.number()),
	})
		.index("by_turnId", ["turnId"])
		.index("by_handledAt", ["handledAt"]),

	assistantProposals: defineTable({
		userId: v.id("users"),
		action: v.string(),
		input: actionInput,
		isAttached: v.boolean(),
		draftId: v.optional(v.id("emailDrafts")),
		...undoFields,
		...proposalState,
	})
		.index("by_userId", ["userId"])
		.index("by_isAttached", ["isAttached"]),

	assistantReminders: defineTable({
		userId: v.id("users"),
		text: v.string(),
		remindAt: v.number(),
	}).index("by_userId_and_remindAt", ["userId", "remindAt"]),

	assistantDeadlineNotices: defineTable({ userId: v.id("users") }).index("by_userId", ["userId"]),

	assistantSlackThreads: defineTable({
		...slackThreadKey,
		latestMessageTs: v.string(),
		answeringSince: v.optional(v.number()),
		conversationId: v.optional(v.id("assistantConversations")),
		cards: v.array(slackCard),
	})
		.index("by_channel_and_threadTs_and_slackUserId", ["channel", "threadTs", "slackUserId"])
		.index("by_conversationId", ["conversationId"]),
};
