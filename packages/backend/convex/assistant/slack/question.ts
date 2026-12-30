const SLACK_MARKUP = /<([^<>|]+)(?:\|([^<>]*))?>/g;
const MENTION = /<@([A-Z0-9]+)(?:\|[^<>]*)?>/g;
const ENTITIES: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&amp;": "&" };

export async function readQuestion(
	text: string,
	botUserId: string,
	loadName: (slackUserId: string) => Promise<string>,
) {
	const mentionedIds = new Set([...text.matchAll(MENTION)].map(([, id = ""]) => id));
	mentionedIds.delete(botUserId);
	const names = new Map(
		await Promise.all([...mentionedIds].map(async (id) => [id, await loadName(id)] as const)),
	);
	return text
		.replaceAll(SLACK_MARKUP, (_markup, target: string, label?: string) => {
			if (target.startsWith("@")) return names.get(target.slice(1)) ?? "";
			if (target.startsWith("#")) return `#${label ?? target.slice(1)}`;
			if (target.startsWith("!")) return label ?? "";
			return label && label !== target ? `${label} (${target})` : target;
		})
		.replaceAll(/&(?:lt|gt|amp);/g, (entity) => ENTITIES[entity] ?? entity)
		.trim();
}
