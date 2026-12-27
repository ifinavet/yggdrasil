import type { UserJSON } from "@clerk/backend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	givePointsTo,
	grantRole,
	insertStudent,
	insertUser,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

async function insertAccount(t: TestBackend, userId: Id<"users">) {
	return await t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			workspaceEmail: "kari@ifinavet.no",
			firstName: "Kari",
			lastName: "Gammel",
			stage: "active",
			google: "existing",
			group: "",
			userId,
			updatedAt: 0,
		}),
	);
}

function rename(t: TestBackend, firstName: string | null, lastName: string | null) {
	return t.mutation(internal.users.clerk.mutations.upsertFromClerk, {
		data: {
			id: "kari",
			email_addresses: [{ id: "email-1", email_address: "kari@example.com" }],
			primary_email_address_id: "email-1",
			first_name: firstName,
			last_name: lastName,
			image_url: "",
			locked: false,
		} as unknown as UserJSON,
	});
}

async function namedPerson(options?: Parameters<typeof setup>[0]) {
	const { t } = await setup(options);
	const user = await insertUser(t, "kari@example.com", {
		externalId: "kari",
		firstName: "Kari",
		lastName: "Gammel",
	});
	const studentId = await insertStudent(t, user._id, { name: "Kari Gammel" });
	const accountId = await insertAccount(t, user._id);
	const admin = await insertUser(t, "admin@example.com");
	await grantRole(t, admin._id, "super-admin");
	return { t, user, studentId, accountId, admin: asUser(t, admin) };
}

describe("a changed name", () => {
	it("reaches the student list, the search and the member account", async () => {
		const { t, studentId, accountId, admin } = await namedPerson();
		await givePointsTo(t, studentId, 1);

		await rename(t, " Kari ", "Ny ");

		const search = (term: string) =>
			admin.query(api.users.students.queries.getAllPaged, {
				search: term,
				paginationOpts: { numItems: 10, cursor: null },
			});
		expect((await search("Ny")).page.map(({ name }) => name)).toEqual(["Kari Ny"]);
		expect((await search("Gammel")).page).toEqual([]);
		expect(await admin.query(api.users.students.queries.getAllWithPoints, {})).toMatchObject([
			{ name: "Kari Ny" },
		]);
		expect(await t.run((ctx) => ctx.db.get(accountId))).toMatchObject({
			firstName: "Kari",
			lastName: "Ny",
		});
	});

	it("keeps the known name when Clerk has none", async () => {
		const { t, studentId, accountId, admin } = await namedPerson();

		await rename(t, null, null);

		const { page } = await admin.query(api.users.students.queries.getAllPaged, {
			paginationOpts: { numItems: 10, cursor: null },
		});
		expect(page.map(({ name }) => name)).toEqual(["Kari Gammel"]);

		expect(await t.run((ctx) => ctx.db.get(studentId))).toMatchObject({ name: "Kari Gammel" });
		expect(await t.run((ctx) => ctx.db.get(accountId))).toMatchObject({ lastName: "Gammel" });
	});
});

describe("listOutdated", () => {
	const all = { paginationOpts: { numItems: 10, cursor: null } };

	it("returns the stored names that differ from the account", async () => {
		const { t, user, studentId, accountId, admin } = await namedPerson();
		const outdated = async () => (await admin.query(api.users.names.listOutdated, all)).page;
		expect(await outdated()).toEqual([]);

		await t.run((ctx) => ctx.db.patch(user._id, { lastName: "Ny" }));
		expect(await outdated()).toEqual([
			{
				student: { id: studentId, name: "Kari Gammel" },
				account: { id: accountId, name: "Kari Gammel" },
			},
		]);

		await t.run((ctx) => ctx.db.patch(accountId, { lastName: "Ny" }));
		expect(await outdated()).toEqual([
			{ student: { id: studentId, name: "Kari Gammel" }, account: null },
		]);

		await t.run((ctx) => ctx.db.patch(user._id, { firstName: "", lastName: "" }));
		expect(await outdated()).toEqual([]);
	});

	it.each(["admin", "internal"] as const)("refuses %s", async (role) => {
		const { t } = await namedPerson();
		const ordinary = await insertUser(t, "vanlig@example.com");
		await grantRole(t, ordinary._id, role);
		await expect(asUser(t, ordinary).query(api.users.names.listOutdated, all)).rejects.toThrow(
			"Unauthorized",
		);
	});
});

describe("copyAll", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	const finish = (t: TestBackend) => t.finishAllScheduledFunctions(vi.runAllTimers, 1000);

	it("repairs old copies", async () => {
		const { t, user, studentId, accountId, admin } = await namedPerson();
		await t.run((ctx) => ctx.db.patch(user._id, { lastName: "Ny" }));

		await admin.mutation(api.users.names.copyAll, {});
		await finish(t);

		expect(await t.run((ctx) => ctx.db.get(studentId))).toMatchObject({ name: "Kari Ny" });
		expect(await t.run((ctx) => ctx.db.get(accountId))).toMatchObject({ lastName: "Ny" });
	});

	it("handles more people than one transaction can read", { timeout: 60_000 }, async () => {
		const { t, admin } = await namedPerson({ transactionLimits: true });
		const people = 1500;
		for (let start = 0; start < people; start += 500) {
			await t.run(async (ctx) => {
				for (let index = start; index < Math.min(start + 500, people); index++) {
					const userId = await ctx.db.insert("users", {
						email: `${index}@example.com`,
						externalId: `${index}`,
						firstName: "Ny",
						lastName: `${index}`,
						image: "",
						locked: false,
					});
					await ctx.db.insert("students", {
						userId,
						name: `Gammel ${index}`,
						studyProgram: "Informatikk",
						degree: "Bachelor",
						year: 1,
					});
				}
			});
		}

		await admin.mutation(api.users.names.copyAll, {});
		await finish(t);

		const old = await t.run((ctx) =>
			ctx.db
				.query("students")
				.withSearchIndex("search_name", (q) => q.search("name", "Gammel"))
				.take(10),
		);
		expect(old.map(({ name }) => name)).toEqual(["Kari Gammel"]);
	});

	it("refuses an admin", async () => {
		const { t } = await namedPerson();
		const ordinary = await insertUser(t, "vanlig@example.com");
		await grantRole(t, ordinary._id, "admin");
		await expect(asUser(t, ordinary).mutation(api.users.names.copyAll, {})).rejects.toThrow(
			"Unauthorized",
		);
	});
});
