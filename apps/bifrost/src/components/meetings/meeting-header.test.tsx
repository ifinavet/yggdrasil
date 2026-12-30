// @vitest-environment jsdom
import { getFunctionName } from "convex/server";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeetingHeader } from "./meeting-header";

const lists: Record<string, unknown> = vi.hoisted(() => ({}));

vi.mock("convex/react", () => ({
	useQuery: (query: Parameters<typeof getFunctionName>[0]) => lists[getFunctionName(query)],
}));

const loaded = {
	"boardMeetings/meetings:list": {
		upcoming: [{ _id: "u", date: "2027-01-12", status: "planned" }],
		past: [{ _id: "p", date: "2026-12-08", status: "held" }],
	},
	"boardMeetings/archive:list": [
		{ _id: "a", date: "2026-11-24", docUrl: "https://docs.google.com/a" },
	],
};

function listStepLinks(href: string, date: string) {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	const container = document.createElement("div");
	const root = createRoot(container);
	act(() => root.render(<MeetingHeader href={href} date={date} />));
	const stepLinks = [...container.querySelectorAll("nav[aria-label='Andre styremøter'] > *")].map(
		(node) => node.getAttribute("href"),
	);
	act(() => root.unmount());
	return stepLinks;
}

afterEach(() => {
	for (const name of Object.keys(lists)) delete lists[name];
	vi.unstubAllGlobals();
});

describe("steps between meetings", () => {
	it.each([
		["/meetings/archive/a", "2026-11-24", [null, "/meetings/p"]],
		["/meetings/p", "2026-12-08", ["/meetings/archive/a", "/meetings/u"]],
		["/meetings/u", "2027-01-12", ["/meetings/p", null]],
		["/meetings/unknown", "2026-12-01", [null, null]],
	])("leads from %s", (href, date, expected) => {
		Object.assign(lists, loaded);
		expect(listStepLinks(href, date)).toEqual(expected);
	});

	it("waits for both lists", () => {
		expect(listStepLinks("/meetings/p", "2026-12-08")).toEqual([null, null]);
	});
});
