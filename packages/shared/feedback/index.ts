import type { FeedbackAnswers, FeedbackField } from "./validation";

export { defaultFeedbackFields, writtenFieldKeys } from "./default-fields";
export * from "./validation";

export function buildEmptyFeedbackAnswers(fields: FeedbackField[]): FeedbackAnswers {
	return Object.fromEntries(fields.map((field) => [field.key, field.type === "options" ? [] : ""]));
}
