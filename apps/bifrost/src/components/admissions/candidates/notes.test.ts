import { expect, it } from "vitest";
import { mergeNotes } from "./notes";

it.each([
	["separate edits", "A\nB\nC", "1\nB\nC", "A\nB\n2", "1\nB\n2"],
	["same edit", "A", "A\nB", "A\nB", "A\nB"],
	["unchanged draft", "A", "B", "A", "B"],
	["different additions", "A", "A\nB", "A\nC", undefined],
	["concurrent creation", "", "A", "B", undefined],
	["delete and edit", "A", "", "B", undefined],
	["deleted note", "A", "", "A", ""],
])("mergeNotes: %s", (_, original, saved, draft, expected) => {
	expect(mergeNotes(original, saved, draft)).toBe(expected);
});
