import { HTML_LIMITED_BOT_UA_RE } from "next/dist/shared/lib/router/utils/html-bots";

const aiCrawlers = [
	"GPTBot",
	"OAI-SearchBot",
	"ChatGPT-User",
	"ClaudeBot",
	"Claude-User",
	"Claude-SearchBot",
	"anthropic-ai",
	"PerplexityBot",
	"Perplexity-User",
	"Amazonbot",
	"Bytespider",
	"CCBot",
	"meta-externalagent",
	"MistralAI-User",
	"DuckAssistBot",
	"cohere-ai",
	"YouBot",
];

export const htmlLimitedBots = new RegExp(
	`${HTML_LIMITED_BOT_UA_RE.source}|${aiCrawlers.join("|")}`,
	"i",
);
