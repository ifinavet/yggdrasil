import { describe, expect, it, vi } from "vitest";
import { htmlLimitedBots } from "./html-limited-bots";

const aiCrawlerUserAgents = [
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.2; +https://openai.com/gptbot",
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; OAI-SearchBot/1.0; +https://openai.com/searchbot",
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +searchbot@anthropic.com)",
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
	"Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Perplexity-User/1.0; +https://perplexity.ai/perplexity-user)",
	"meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)",
	"CCBot/2.0 (https://commoncrawl.org/faq/)",
];

const defaultLimitedUserAgents = [
	"Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
	"facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
	"Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
	"LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)",
	"Twitterbot/1.0",
];

const browserUserAgents = [
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:141.0) Gecko/20100101 Firefox/141.0",
];

describe("htmlLimitedBots", () => {
	it.each(aiCrawlerUserAgents)("puts metadata in the head for %s", (userAgent) => {
		expect(htmlLimitedBots.test(userAgent)).toBe(true);
	});

	it.each(defaultLimitedUserAgents)("keeps the Next default for %s", (userAgent) => {
		expect(htmlLimitedBots.test(userAgent)).toBe(true);
	});

	it.each(browserUserAgents)("keeps streaming metadata for %s", (userAgent) => {
		expect(htmlLimitedBots.test(userAgent)).toBe(false);
	});

	it("is the pattern midgard hands to Next", async () => {
		vi.stubEnv("NEXT_PUBLIC_CONVEX_URL", "https://example.convex.cloud");
		const { default: nextConfig } = await import("../../next.config");
		expect(nextConfig.htmlLimitedBots).toBe(htmlLimitedBots);
		vi.unstubAllEnvs();
	});
});
