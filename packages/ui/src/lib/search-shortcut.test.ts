import { describe, expect, it } from "vitest";
import { getSearchShortcutKeys } from "./search-shortcut";

describe("getSearchShortcutKeys", () => {
	it("shows the command key on Macs", () => {
		expect(getSearchShortcutKeys("macOS")).toEqual(["⌘", "K"]);
		expect(getSearchShortcutKeys("MacIntel")).toEqual(["⌘", "K"]);
	});

	it("shows Ctrl everywhere else", () => {
		expect(getSearchShortcutKeys("Windows")).toEqual(["Ctrl", "K"]);
		expect(getSearchShortcutKeys("Win32")).toEqual(["Ctrl", "K"]);
		expect(getSearchShortcutKeys("Linux x86_64")).toEqual(["Ctrl", "K"]);
		expect(getSearchShortcutKeys("iPad")).toEqual(["Ctrl", "K"]);
		expect(getSearchShortcutKeys("iPhone")).toEqual(["Ctrl", "K"]);
	});
});
