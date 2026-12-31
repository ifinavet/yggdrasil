import { describe, expect, it } from "vitest";
import { getRefusalMessage, requireValue, setupAdminAndEditor } from "../../test/fixtures";
import { api } from "../_generated/api";

const pageMutations = api.pages.mutations;

const IDENTIFIERS = [
	["Om oss", "om-oss"],
	["Ærlig Østkant på Åsen", "aerlig-ostkant-pa-asen"],
	["Vedtekter  for\tNavet", "vedtekter-for-navet"],
	["Åpenhet & samarbeid (2026)", "apenhet-&-samarbeid-(2026)"],
	["Café-kveld", "café-kveld"],
] as const;

describe("external page identifiers", () => {
	it.each(IDENTIFIERS)("creates %j as %j", async (title, identifier) => {
		const { t, editor } = await setupAdminAndEditor();
		await editor.mutation(pageMutations.createExternalPage, {
			title,
			content: "",
			published: true,
		});
		const pages = await t.run((ctx) => ctx.db.query("externalPages").collect());
		expect(pages).toMatchObject([{ title, identifier }]);
	});

	it.each(IDENTIFIERS)("renames a page to %j as %j", async (title, identifier) => {
		const { t, editor } = await setupAdminAndEditor();
		const id = await t.run((ctx) =>
			ctx.db.insert("externalPages", {
				title: "Gammel tittel",
				identifier: "gammel-tittel",
				content: "",
				published: true,
				updatedAt: 0,
			}),
		);
		await editor.mutation(pageMutations.updateExternalPage, {
			id,
			title,
			content: "",
			published: true,
		});
		expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({ title, identifier });
	});
});

describe("an address that is taken", () => {
	it("is refused for a new page and a new title", async () => {
		const { t, editor } = await setupAdminAndEditor();
		const page = { content: "", published: true };
		for (const title of ["Om oss", "Kontakt"])
			await editor.mutation(pageMutations.createExternalPage, { ...page, title });
		const [firstPage, secondPage] = await t.run((ctx) => ctx.db.query("externalPages").collect());
		const refusals = [
			editor.mutation(pageMutations.createExternalPage, { ...page, title: "Om  oss" }),
			editor.mutation(pageMutations.updateExternalPage, {
				...page,
				id: requireValue(secondPage)._id,
				title: "om oss",
			}),
		];
		for (const refusal of refusals)
			expect(await getRefusalMessage(refusal)).toContain("allerede en side");
		await editor.mutation(pageMutations.updateExternalPage, {
			...page,
			id: requireValue(firstPage)._id,
			title: "Om oss",
			content: "<p>Ny</p>",
		});
		const pages = await t.run((ctx) => ctx.db.query("externalPages").collect());
		expect(pages.map(({ title, content }) => [title, content])).toEqual([
			["Om oss", "<p>Ny</p>"],
			["Kontakt", ""],
		]);
	});
});

describe("the owner and review of a resource", () => {
	const resource = {
		title: "Bestille mat",
		excerpt: "",
		content: "",
		icon: "pencil",
		published: true,
	};

	it("only moves the review date when someone has reviewed the text", async () => {
		const { t, editor } = await setupAdminAndEditor();
		const loadResource = async () =>
			requireValue(await t.run((ctx) => ctx.db.query("resources").unique()));
		await editor.mutation(pageMutations.createResource, {
			...resource,
			owner: "Bedriftskontakt",
			reviewed: true,
		});
		const { _id: id, owner, reviewedAt } = await loadResource();
		expect(owner).toBe("Bedriftskontakt");
		expect(reviewedAt).toBeGreaterThan(0);
		await t.run((ctx) => ctx.db.patch(id, { reviewedAt: 1 }));
		await editor.mutation(pageMutations.updateResource, { ...resource, id, reviewed: false });
		expect(await loadResource()).toMatchObject({ reviewedAt: 1 });
		expect((await loadResource()).owner).toBeUndefined();
		await editor.mutation(pageMutations.updateResource, { ...resource, id, reviewed: true });
		expect((await loadResource()).reviewedAt).toBeGreaterThan(1);
	});

	it("keeps the shared favorite until an editor changes it", async () => {
		const { t, editor } = await setupAdminAndEditor();
		const loadResource = async () =>
			requireValue(await t.run((ctx) => ctx.db.query("resources").unique()));
		await editor.mutation(pageMutations.createResource, { ...resource, favorite: true });
		const { _id: id } = await loadResource();
		await editor.mutation(pageMutations.updateResource, { ...resource, id });
		expect((await loadResource()).favorite).toBe(true);
		await editor.mutation(pageMutations.updateResource, { ...resource, id, favorite: false });
		expect((await loadResource()).favorite).toBe(false);
	});
});
