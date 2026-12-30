import { expect, it } from "vitest";
import { moveItem } from "./move-item";

it("moves an item up or down without touching the input", () => {
	const items = ["a", "b", "c"];
	expect(moveItem(items, 1, -1)).toEqual(["b", "a", "c"]);
	expect(moveItem(items, 1, 1)).toEqual(["a", "c", "b"]);
	expect(items).toEqual(["a", "b", "c"]);
});
