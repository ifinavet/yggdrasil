import { expect, it } from "vitest";

const sharedTests: Record<string, string> = import.meta.glob(
	["../**/*.test.ts", "!../**/*.isolated.test.ts"],
	{ query: "?raw", import: "default", eager: true },
);

it("module mocks only in isolated tests", () => {
	const mocking = Object.keys(sharedTests).filter((path) =>
		/\bvi\s*\.\s*(mock|doMock)\(/.test(sharedTests[path] ?? ""),
	);
	expect(
		mocking,
		"Other test files share these modules. Rename the file to *.isolated.test.ts.",
	).toEqual([]);
});
