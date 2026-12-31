import type { FeedbackAnswers, FeedbackField } from "./validation";

export { defaultFeedbackFields, writtenFieldKeys } from "./default-fields";
export * from "./validation";

export function buildEmptyFeedbackAnswers(fields: FeedbackField[]): FeedbackAnswers {
	return Object.fromEntries(fields.map((field) => [field.key, field.type === "options" ? [] : ""]));
}

export function buildPrefilledAnswers(
	fields: FeedbackField[],
	key?: string,
	answer?: string,
): FeedbackAnswers {
	const values = buildEmptyFeedbackAnswers(fields);
	const field = fields.find((item) => item.key === key && item.type === "rating");
	if (field && answer && /^[1-5]$/.test(answer)) values[field.key] = Number(answer);
	return values;
}
