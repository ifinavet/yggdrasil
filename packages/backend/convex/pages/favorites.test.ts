import { describe, expect, it } from "vitest";
import { asUser, getRefusalMessage, grantRole, insertUser, setup } from "../../test/fixtures";
import { api } from "../_generated/api";

const { listUserFavorites, set } = api.pages.favorites;

async function setupResources() {
	const { t } = await setup();
	const [bedpres, food] = await t.run((ctx) =>
		Promise.all(
			(["Hvordan holde bedpres", "Bestille mat"] as const).map((title, index) =>
				ctx.db.insert("resources", {
					title,
					content: "",
					excerpt: "",
					tag: "Bedpres",
					favorite: index === 0,
					published: true,
					updatedAt: 0,
				}),
			),
		),
	);
	if (!bedpres || !food) throw new Error("Expected two resources");
	const signIn = async (email: string) => {
		const user = await insertUser(t, email);
		await grantRole(t, user._id, "internal");
		const as = asUser(t, user);
		const loadFavorites = async () => {
			const { folders, resources } = await as.query(listUserFavorites, {});
			return [...folders, ...resources.map(({ _id }) => _id)];
		};
		return { as, loadFavorites };
	};
	return { t, bedpres, food, signIn };
}

describe("favorite resources", () => {
	it("starts with the shared favorites, and lets each user change their own", async () => {
		const { bedpres, food, signIn } = await setupResources();
		const { as, loadFavorites } = await signIn("intern@example.com");
		const secondStudent = await signIn("annen@example.com");
		expect(await loadFavorites()).toEqual([bedpres]);

		await as.mutation(set, { target: food, favorite: true });
		await as.mutation(set, { target: "Bedpres", favorite: true });
		await as.mutation(set, { target: bedpres, favorite: false });
		expect(await loadFavorites()).toEqual(["Bedpres", food]);
		expect(await secondStudent.loadFavorites()).toEqual([bedpres]);

		await as.mutation(set, { target: food, favorite: false });
		await as.mutation(set, { target: "Bedpres", favorite: false });
		await as.mutation(set, { target: bedpres, favorite: true });
		expect(await loadFavorites()).toEqual([bedpres]);
	});

	it("hides favorites that are no longer published", async () => {
		const { t, bedpres, food, signIn } = await setupResources();
		const { as, loadFavorites } = await signIn("intern@example.com");
		await as.mutation(set, { target: "Bedpres", favorite: true });
		await t.run(async (ctx) => {
			await ctx.db.patch(bedpres, { published: false });
			await ctx.db.patch(food, { published: false });
		});
		expect(await loadFavorites()).toEqual([]);
	});

	it("refuses something that does not exist", async () => {
		const { signIn } = await setupResources();
		const { as } = await signIn("intern@example.com");
		expect(await getRefusalMessage(as.mutation(set, { target: "Tull", favorite: true }))).toBe(
			"Fant ikke ressursen eller mappen.",
		);
	});

	it("refuses a student without an internal role", async () => {
		const { t, bedpres } = await setupResources();
		const student = asUser(t, await insertUser(t, "student@example.com"));
		for (const refusal of await Promise.all([
			getRefusalMessage(student.query(listUserFavorites, {})),
			getRefusalMessage(student.mutation(set, { target: bedpres, favorite: true })),
		])) {
			expect(refusal).toContain("Unauthorized");
		}
	});
});
