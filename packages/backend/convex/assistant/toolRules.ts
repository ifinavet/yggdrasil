import type { ModelMessage } from "ai";

const RULES_BLOCK = /^<regler>\n([\s\S]*?)\n<\/regler>\s*/;
const TAG_START = /<[\s/]{0,5}regler\b/gi;

const stepRules = new WeakMap<readonly ModelMessage[], Set<string>>();

export const removeRules = (text: string) => text.replace(RULES_BLOCK, "");

const readRules = (messages: readonly ModelMessage[]) =>
	messages
		.flatMap(({ role, content }) => (role === "tool" ? content : []))
		.map((part) =>
			part.type === "tool-result" && part.output.type === "text"
				? (RULES_BLOCK.exec(part.output.value)?.[1] ?? "")
				: "",
		)
		.join("\n");

export function addNewRules(
	text: string,
	rules: readonly string[],
	messages: readonly ModelMessage[],
) {
	const sentRules = readRules(messages);
	const shownRules = stepRules.get(messages) ?? new Set();
	const newRules = rules.filter((rule) => !shownRules.has(rule) && !sentRules.includes(rule));
	stepRules.set(messages, new Set([...shownRules, ...newRules]));
	const safeText = text.replaceAll(TAG_START, "[regler");
	return newRules.length > 0
		? `<regler>\n${newRules.join("\n\n")}\n</regler>\n\n${safeText}`
		: safeText;
}
