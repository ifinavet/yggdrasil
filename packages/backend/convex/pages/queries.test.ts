import { describe, expect, it } from "vitest";
import {
	asUser,
	grantRole,
	insertUser,
	refusalMessageFrom,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api } from "../_generated/api";

async function asInternal(t: TestBackend) {
	const internal = await insertUser(t, "intern@example.com");
	await grantRole(t, internal._id, "internal");
	return asUser(t, internal);
}

async function insertResource(t: TestBackend) {
	return await t.run((ctx) =>
		ctx.db.insert("resources", {
			title: "Budsjett",
			content: "<p>Internt</p>",
			excerpt: "",
			favorite: true,
			published: true,
			updatedAt: 0,
		}),
	);
}

describe("getAllGroupedByTag", () => {
	it("groups published resources by tag in the order the tags first appear", async () => {
		const { t } = await setup();
		await t.run(async (ctx) => {
			for (const [title, tag, published] of [
				["Budsjett", "Økonomi", true],
				["Romlån", "Arrangement", true],
				["Regnskap", "Økonomi", true],
				["Uten tag", undefined, true],
				["Utkast", "Økonomi", false],
			] as const) {
				await ctx.db.insert("resources", {
					title,
					content: "",
					excerpt: "",
					tag,
					published,
					updatedAt: 0,
				});
			}
		});

		const { groupedByTag, unpublishedResources } = await (await asInternal(t)).query(
			api.pages.queries.getAllGroupedByTag,
		);

		expect(
			groupedByTag.map(({ tag, resources }) => ({
				tag,
				titles: resources.map((resource) => resource.title),
			})),
		).toEqual([
			{ tag: "Økonomi", titles: ["Budsjett", "Regnskap"] },
			{ tag: "Arrangement", titles: ["Romlån"] },
			{ tag: "uncategorized", titles: ["Uten tag"] },
		]);
		expect(unpublishedResources).toEqual([]);
	});
});

describe("internal resources", () => {
	it("refuses a visitor who is not signed in", async () => {
		const { t } = await setup();
		const id = await insertResource(t);

		await expect(t.query(api.pages.queries.getAllGroupedByTag)).rejects.toThrow();
		await expect(t.query(api.pages.queries.getResourceById, { id })).rejects.toThrow();
		await expect(t.query(api.pages.queries.getFavorites)).rejects.toThrow();
	});

	it("refuses a signed-in student without an internal role", async () => {
		const { t } = await setup();
		const id = await insertResource(t);
		const student = asUser(t, await insertUser(t, "student@example.com"));

		const refusals = await Promise.all([
			refusalMessageFrom(student.query(api.pages.queries.getAllGroupedByTag)),
			refusalMessageFrom(student.query(api.pages.queries.getResourceById, { id })),
			refusalMessageFrom(student.query(api.pages.queries.getFavorites)),
		]);

		for (const refusal of refusals) {
			expect(refusal).toContain("Unauthorized");
		}
	});

	it("returns the resource and the favorites to an internal", async () => {
		const { t } = await setup();
		const id = await insertResource(t);
		const internal = await asInternal(t);

		const resource = await internal.query(api.pages.queries.getResourceById, { id });
		const favorites = await internal.query(api.pages.queries.getFavorites);

		expect(resource.content).toBe("<p>Internt</p>");
		expect(favorites.map((favorite) => favorite._id)).toEqual([id]);
	});
});
