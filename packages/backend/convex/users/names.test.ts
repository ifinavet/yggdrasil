import type { UserJSON } from "@clerk/backend";
import { describe, expect, it } from "vitest";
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

async function namedPerson() {
	const { t } = await setup();
	const user = await insertUser(t, "kari@example.com", {
		externalId: "kari",
		firstName: "Kari",
		lastName: "Gammel",
	});
	const studentId = await insertStudent(t, user._id);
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
		const { t, accountId, admin } = await namedPerson();

		await rename(t, null, null);

		const { page } = await admin.query(api.users.students.queries.getAllPaged, {
			paginationOpts: { numItems: 10, cursor: null },
		});
		expect(page.map(({ name }) => name)).toEqual(["Kari Gammel"]);
		expect(await t.run((ctx) => ctx.db.get(accountId))).toMatchObject({ lastName: "Gammel" });
	});
});

describe("student search", () => {
	it.each([
		["first name", "Kari", ["Kari Gammel"]],
		["last name", "Gammel", ["Kari Gammel", "Ola Gammel"]],
		["full name", "Kari Gammel", ["Kari Gammel", "Ola Gammel"]],
		["start of a name", "Kar", ["Kari Gammel"]],
		["user without a student profile", "Uten", []],
		["unknown name", "Finnesikke", []],
	])("finds by %s", async (_case, search, expected) => {
		const { t, admin } = await namedPerson();
		const other = await insertUser(t, "ola@example.com", { firstName: "Ola", lastName: "Gammel" });
		await insertStudent(t, other._id);
		await insertUser(t, "uten@example.com", { firstName: "Uten", lastName: "Profil" });

		const result = await admin.query(api.users.students.queries.getAllPaged, {
			search,
			paginationOpts: { numItems: 10, cursor: null },
		});
		expect(result.page.map(({ name }) => name)).toEqual(expected);
		expect(result.isDone).toBe(true);
	});
});
