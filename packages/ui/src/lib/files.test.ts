import { describe, expect, it } from "vitest";
import { getFileProblem, getFileType, MAX_IMAGE_BYTES } from "@workspace/shared/files";

describe("getFileType", () => {
	it.each([
		["Plan.PDF", "application/pdf"],
		["bilde.fra.mobil.jpeg", "image/jpeg"],
		["program.exe", undefined],
		["uten-endelse", undefined],
		["", undefined],
	])("%s", (name, type) => expect(getFileType(name)).toBe(type));
});

describe("getFileProblem", () => {
	it.each([
		["plan.pdf", 10_000_000, undefined],
		["plan.pdf", 10_000_001, "Filen kan være høyst 10 MB."],
		["logo.png", MAX_IMAGE_BYTES, undefined],
		["logo.png", MAX_IMAGE_BYTES + 1, "Bildet kan være høyst 1 MB."],
		["plan.pdf", 0, "Filen er tom."],
		["film.mp4", 1, "Filen må være PDF, Word, Excel, CSV, tekst eller et bilde."],
	])("%s with %d bytes", (name, size, problem) => expect(getFileProblem(name, size)).toBe(problem));
});
