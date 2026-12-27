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

describe("copyAll", () => {
	it("repairs old copies once and only for super-admins", async () => {
		const { t, user, studentId, accountId, admin } = await namedPerson();
		await t.run((ctx) => ctx.db.patch(user._id, { lastName: "Ny" }));

		expect(await admin.mutation(api.users.names.copyAll, {})).toEqual({ copied: 2 });
		expect(await t.run((ctx) => ctx.db.get(studentId))).toMatchObject({ name: "Kari Ny" });
		expect(await t.run((ctx) => ctx.db.get(accountId))).toMatchObject({ lastName: "Ny" });
		expect(await admin.mutation(api.users.names.copyAll, {})).toEqual({ copied: 0 });

		const ordinary = await insertUser(t, "vanlig@example.com");
		await grantRole(t, ordinary._id, "admin");
		await expect(asUser(t, ordinary).mutation(api.users.names.copyAll, {})).rejects.toThrow(
			"Unauthorized",
		);
	});
});
