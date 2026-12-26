import { describe, expect, it } from "vitest";
import { setupAdminAndEditor } from "../../test/fixtures";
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
