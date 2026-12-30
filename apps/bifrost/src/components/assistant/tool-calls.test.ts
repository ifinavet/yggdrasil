import { describe, expect, it } from "vitest";
import { formatToolCall, getToolActivity } from "./tool-calls";

describe("getToolActivity", () => {
	it.each([
		[undefined, "listening"],
		["read_document", "searching"],
		["search_web", "searching"],
		["read_code", "searching"],
		["propose_action", "solving"],
		["new_tool", "solving"],
	])("%s", (name, activity) => {
		expect(getToolActivity(name ? { name } : undefined)).toBe(activity);
	});
});

describe("formatToolCall", () => {
	it.each([
		["search_web", "Bekk", "active", "Søker på nettet: Bekk"],
		["read_document", "Bedpresguide", "finished", "Leste Bedpresguide"],
		["read_document", undefined, "failed", "Klarte ikke å lese et dokument"],
		["search_code", "waitlist", "finished", "Søkte i koden: waitlist"],
		["read_code", "apps/hugin/page.tsx", "finished", "Leste apps/hugin/page.tsx"],
		["propose_action", "Fjelltopp", "failed", "Klarte ikke å lage et forslag: Fjelltopp"],
		["show_chart", "Salg", "finished", "Laget et diagram: Salg"],
		["new_tool", undefined, "finished", "Hentet informasjon"],
	] as const)("%s %s %s", (name, detail, state, text) => {
		expect(formatToolCall({ name, detail }, state)).toBe(text);
	});
});
