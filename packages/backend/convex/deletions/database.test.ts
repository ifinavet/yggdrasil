import { describe, expect, it } from "vitest";
import { setup } from "../../test/fixtures";
import type { Id } from "../_generated/dataModel";
import {
	getUnfilteredWriter,
	guardDatabaseReader,
	guardDatabaseWriter,
	purge,
	withDeleted,
} from "./database";

const buildCompany = (name: string, logo: Id<"companyLogos">, deletedAt?: number) => ({
	name,
	orgNumber: 1,
	description: "",
	mainSponsor: false,
	logo,
	deletedAt,
});

async function createDeletedCompanies() {
	const { t, companyId } = await setup();
	const ids = await t.run(async (ctx) => {
		const logo = (await ctx.db.query("companyLogos").first())?._id as Id<"companyLogos">;
		await ctx.db.delete(companyId);
		const hidden = await ctx.db.insert("companies", buildCompany("Slettet", logo, 1));
		const live = await ctx.db.insert("companies", buildCompany("Synlig", logo));
		await ctx.db.insert("companies", buildCompany("Slettet to", logo, 2));
		return { hidden, live, logo };
	});
	return { t, ...ids };
}

describe("the filtered database", () => {
	it("hides deleted rows from every way of reading a table", async () => {
		const { t, hidden, live } = await createDeletedCompanies();
		await t.run(async (ctx) => {
			const db = guardDatabaseReader(ctx.db);
			expect(await db.get(hidden)).toBeNull();
			expect(await db.get("companies", hidden)).toBeNull();
			expect((await db.get(live))?.name).toBe("Synlig");
			expect((await db.get("companies", live))?.name).toBe("Synlig");

			const iterated: string[] = [];
			for await (const row of db.query("companies")) iterated.push(row.name);
			const results = [
				iterated,
				(await db.query("companies").collect()).map(({ name }) => name),
				(await db.query("companies").fullTableScan().collect()).map(({ name }) => name),
				(await db.query("companies").take(1)).map(({ name }) => name),
				(await db.query("companies").order("desc").take(3)).map(({ name }) => name),
				[(await db.query("companies").first())?.name],
				[(await db.query("companies").unique())?.name],
				(
					await db
						.query("companies")
						.withIndex("by_orgNumber", (q) => q.eq("orgNumber", 1))
						.order("desc")
						.collect()
				).map(({ name }) => name),
				(
					await db
						.query("companies")
						.withSearchIndex("search_name", (q) => q.search("name", "Synlig Slettet"))
						.collect()
				).map(({ name }) => name),
				(
					await db
						.query("companies")
						.filter((q) => q.eq(q.field("mainSponsor"), false))
						.collect()
				).map(({ name }) => name),
				(await db.query("companies").paginate({ numItems: 1, cursor: null })).page.map(
					({ name }) => name,
				),
			];
			expect(results).toEqual(results.map(() => ["Synlig"]));
		});
	});

	it("leaves other tables alone, also when they have their own deletedAt", async () => {
		const { t, logo } = await createDeletedCompanies();
		await t.run(async (ctx) => {
			const db = guardDatabaseReader(ctx.db);
			expect((await db.get(logo))?.name).toBe("logo");
			expect(await db.query("companyLogos").collect()).toHaveLength(1);
			expect(db.normalizeId("companyLogos", logo)).toBe(logo);
		});
	});

	it("writes to live rows, and treats a deleted row as missing", async () => {
		const { t, hidden, live, logo } = await createDeletedCompanies();
		await t.run(async (ctx) => {
			const db = guardDatabaseWriter(ctx.db);
			await db.patch(live, { description: "a" });
			await db.patch("companies", live, { name: "Endret" });
			expect(await db.get(live)).toMatchObject({ name: "Endret", description: "a" });
			await db.replace(live, buildCompany("Byttet", logo));
			await db.replace("companies", live, buildCompany("Byttet igjen", logo));
			expect((await db.get(live))?.name).toBe("Byttet igjen");
			await db.patch(logo, { name: "ny logo" });

			await expect(db.patch(hidden, { name: "x" })).rejects.toThrow("nonexistent document");
			await expect(db.replace(hidden, buildCompany("x", logo))).rejects.toThrow(
				"nonexistent document",
			);
		});
	});

	it("refuses to hard delete a guarded row and names the helper to use", async () => {
		const { t, live, logo } = await createDeletedCompanies();
		await t.run(async (ctx) => {
			const db = guardDatabaseWriter(ctx.db);
			// @ts-expect-error companies must be soft deleted
			await expect(db.delete(live)).rejects.toThrow("deleted with softDelete()");
			// @ts-expect-error companies must be soft deleted
			await expect(db.delete("companies", live)).rejects.toThrow("deleted with softDelete()");
			expect(await ctx.db.get(live)).not.toBeNull();

			await db.delete(logo);
			expect(await ctx.db.get(logo)).toBeNull();
			await purge({ db }, live);
			expect(await ctx.db.get(live)).toBeNull();
		});
	});

	it("still reads and writes deleted rows through the escape hatches", async () => {
		const { t, hidden } = await createDeletedCompanies();
		await t.run(async (ctx) => {
			const db = guardDatabaseWriter(ctx.db);
			expect((await withDeleted({ db }).get(hidden))?.name).toBe("Slettet");
			expect((await withDeleted(ctx).get(hidden))?.name).toBe("Slettet");
			await getUnfilteredWriter({ db }).patch(hidden, { deletedAt: undefined });
			expect((await db.get(hidden))?.name).toBe("Slettet");
		});
	});
});
