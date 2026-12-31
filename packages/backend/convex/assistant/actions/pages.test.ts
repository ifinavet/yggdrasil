import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertArticle, setupMember } from "../../../test/assistant";
import { setup } from "../../../test/fixtures";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupEditor() {
	const { t } = await setup();
	const editor = await setupMember(t, { role: "editor" });
	const findPage = () => t.run((ctx) => ctx.db.query("externalPages").first());
	return { t, editor, findPage };
}

const page = { title: "For bedrifter", text: "Vi har **40** plasser." };

describe("pages on ifinavet.no", () => {
	it("are written, corrected, renamed and published", async () => {
		const { editor, findPage } = await setupEditor();
		await editor.runAction("pages.create", page);
		expect(await findPage()).toMatchObject({ title: page.title, published: false });
		const article = page.title;
		await editor.runAction("pages.replaceText", { article, oldText: "40", newText: "60" });
		await editor.runAction("pages.addText", { article, text: "Ta kontakt." });
		await editor.runAction("pages.setPublished", { article, isPublished: true });
		await editor.runAction("pages.rename", { article, title: "Bedrifter" });
		const savedPage = await findPage();
		expect(savedPage).toMatchObject({ title: "Bedrifter", published: true });
		expect(savedPage?.content).toContain("<strong>60</strong>");
		expect(savedPage?.content).toContain("Ta kontakt.");
	});

	it("keep the special characters around a corrected text", async () => {
		const { t, editor, findPage } = await setupEditor();
		await editor.runAction("pages.create", page);
		await t.run(async (ctx) => {
			const savedPage = await ctx.db.query("externalPages").first();
			if (savedPage)
				await ctx.db.patch(savedPage._id, { content: "<p>&euro;40 &amp; mat&hellip;</p>" });
		});
		await editor.runAction("pages.replaceText", {
			article: page.title,
			oldText: "40 & mat",
			newText: "60 < 70",
		});
		expect((await findPage())?.content).toBe("<p>&euro;60 &lt; 70&hellip;</p>");
	});

	it("shows the text that is there when the old text is wrong", async () => {
		const { editor } = await setupEditor();
		await editor.runAction("pages.create", page);
		expect(
			await editor.getProblem("pages.replaceText", {
				article: page.title,
				oldText: "50 plasser",
				newText: "60 plasser",
			}),
		).toContain("Vi har 40 plasser.");
	});

	it("lists the pages when the title is wrong", async () => {
		const { editor } = await setupEditor();
		await editor.runAction("pages.create", page);
		expect(await editor.getProblem("pages.rename", { article: "Ukjent", title: "Ny" })).toContain(
			"For bedrifter",
		);
	});

	it("are closed to people who cannot edit", async () => {
		const { t, findPage } = await setupEditor();
		const intern = await setupMember(t);
		expect(await intern.getProblem("pages.create", page)).toContain("ikke tilgang");
		expect(await findPage()).toBeNull();
	});
});

describe("articles in Ressurser", () => {
	it("change only the details that were mentioned", async () => {
		const { t, editor } = await setupEditor();
		const id = await insertArticle(t, { owner: "Kari" });
		await editor.runAction("resources.update", { article: "Bedpres", folder: "Mat" });
		await editor.runAction("resources.setPublished", { article: "Bedpres", isPublished: false });
		expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
			title: "Bedpres",
			tag: "Mat",
			owner: "Kari",
			icon: "book",
			published: false,
		});
	});

	it("reuse the folder that is there, and say when it is new", async () => {
		const { t, editor } = await setupEditor();
		await insertArticle(t);
		const article = { title: "Stand", excerpt: "Slik står du på stand", text: "Book bord." };
		const getFolder = async (folder: string) => {
			const { card } = await editor.runAction("resources.create", { ...article, folder });
			return card?.changes.find(({ label }) => label === "Mappe")?.to;
		};
		expect(await getFolder("guider")).toBe("Guider");
		expect(await getFolder("Messer")).toBe("Messer (ny mappe)");
		const tags = await t.run(async (ctx) =>
			(await ctx.db.query("resources").collect()).map(({ tag }) => tag),
		);
		expect(tags).toEqual(["Guider", "Guider", "Messer"]);
	});

	it.each([
		["a long title", { title: "a".repeat(81) }],
		["a short summary", { excerpt: "Kort" }],
		["no folder", { folder: " " }],
	])("refuse %s", async (_, change) => {
		const { editor } = await setupEditor();
		const input = {
			title: "Stand",
			excerpt: "Slik står du på stand",
			text: "Book bord.",
			folder: "Guider",
			...change,
		};
		expect(await editor.getProblem("resources.create", input)).toContain("✖");
	});
});
