import { afterEach, describe, expect, it, vi } from "vitest";
import { buildCodeArchive } from "../../test/assistant";
import { Codebase } from "./codebase";

const PAGE = "apps/bifrost/src/app/(admin)/events/[slug]/page.tsx";
const LONG = "packages/shared/long.ts";

const FILES = {
	[PAGE]:
		'import { waitlist } from "./waitlist";\nconst title = "Påmelding";\n\n\tconst isWaitlist = true;',
	"packages/backend/convex/waitlist.ts": "export const MAX_WAITLIST = 20;",
	"packages/shared/title.ts": "export const title = 1;",
	"packages/shared/other.ts": "export const title = 2;",
	[LONG]: Array.from({ length: 450 }, (_, index) => `line${index + 1}`).join("\n"),
	"packages/backend/convex/waitlist.test.ts": "waitlist",
	"packages/backend/test/waitlist.ts": "waitlist",
	"packages/backend/convex/localSeed.ts": "waitlist",
	"packages/backend/convex/products/seed.ts": "waitlist",
	"packages/backend/convex/_generated/api.ts": "waitlist",
	"pnpm-lock.yaml": "waitlist",
};

function stubArchive() {
	const archive = buildCodeArchive(FILES);
	const download = vi.fn(async (_url: string) => new Response(archive));
	vi.stubGlobal("fetch", download);
	return download;
}

afterEach(() => vi.unstubAllGlobals());

describe("search", () => {
	it("finds the code but not tests, made-up data or generated files", async () => {
		stubArchive();
		const found = await new Codebase().search(["WAITLIST"]);
		expect(found.map(({ title }) => title)).toEqual(["packages/backend/convex/waitlist.ts", PAGE]);
		expect(found[1]).toMatchObject({
			url: "https://github.com/ifinavet/yggdrasil/blob/main/apps/bifrost/src/app/(admin)/events/%5Bslug%5D/page.tsx",
			text: "4: const isWaitlist = true;",
		});
	});

	it("puts files with the rare word first, whatever order the words come in", async () => {
		stubArchive();
		const [first] = await new Codebase().search(["title påmelding"]);
		expect(first).toMatchObject({ title: PAGE, text: '2: const title = "Påmelding";' });
	});

	it("finds nothing for unknown words", async () => {
		stubArchive();
		expect(await new Codebase().search(["finnesikke"])).toEqual([]);
	});

	it("downloads once, and sends nothing about the question", async () => {
		const download = stubArchive();
		const codebase = new Codebase();
		await codebase.search(["waitlist"]);
		await codebase.read(PAGE, 1);
		expect(download.mock.calls.map(([url]) => url)).toEqual([
			"https://github.com/ifinavet/yggdrasil/archive/refs/heads/main.zip",
		]);
	});

	it("fails when GitHub does not answer", async () => {
		vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
		await expect(new Codebase().search(["waitlist"])).rejects.toThrow("GitHub answered 503");
	});
});

describe("read", () => {
	it.each([
		["from the start", 1, "Linje 1 til 400 av 450\nline1\n", "\nline400"],
		["the rest", 401, "Linje 401 til 450 av 450\nline401\n", "\nline450"],
		["the last line", 450, "Linje 450 til 450 av 450\n", "\nline450"],
	])("reads %s", async (_, fromLine, start, end) => {
		stubArchive();
		const text = (await new Codebase().read(LONG, fromLine))?.text ?? "";
		expect(text.startsWith(start)).toBe(true);
		expect(text.endsWith(end)).toBe(true);
	});

	it("finds nothing past the end", async () => {
		stubArchive();
		expect(await new Codebase().read(LONG, 451)).toBeNull();
	});

	it.each(["packages/shared/missing.ts", "pnpm-lock.yaml", "../.env"])(
		"does not find %s",
		async (path) => {
			stubArchive();
			expect(await new Codebase().read(path, 1)).toBeNull();
		},
	);
});
