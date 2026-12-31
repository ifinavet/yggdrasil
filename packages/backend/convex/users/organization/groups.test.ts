import { describe, expect, it } from "vitest";
import { buildPeriodFields } from "../../../test/admissions-fixtures";
import { asUser, grantRole, insertUser, setup } from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

it("lets signed-in applicants read only group ids and names", async () => {
	const { t } = await setup();
	const student = await insertUser(t, "student@uio.no");
	const outsider = await insertUser(t, "outsider@example.test");
	const groupId = await t.run((ctx) =>
		ctx.db.insert("internalGroups", {
			name: "Web",
			description: "Private internal description",
		}),
	);

	await expect(
		asUser(t, student).query(api.admissions.queries.availableGroups, {}),
	).resolves.toEqual([{ _id: groupId, name: "Web" }]);
	await expect(
		asUser(t, outsider).query(api.admissions.queries.availableGroups, {}),
	).resolves.toEqual([{ _id: groupId, name: "Web" }]);
	await expect(t.query(api.admissions.queries.availableGroups, {})).rejects.toThrow(/Unauthorized/);
});

it("keeps group management admin-only and prevents deleting a referenced group", async () => {
	const { t } = await setup();
	const student = await insertUser(t, "student@uio.no");
	const admin = await insertUser(t, "admin@example.test");
	await grantRole(t, admin._id, "admin");
	const studentClient = asUser(t, student);
	const adminClient = asUser(t, admin);

	await expect(
		studentClient.mutation(api.users.organization.groups.save, {
			name: "Web",
			description: "",
		}),
	).rejects.toThrow(/Unauthorized/);

	const groupId = await adminClient.mutation(api.users.organization.groups.save, {
		name: "Web",
		description: "Web group",
		leader: admin._id,
	});
	const update = { groupId, name: "Web", description: "Updated description" };
	await expect(studentClient.mutation(api.users.organization.groups.save, update)).rejects.toThrow(
		/Unauthorized/,
	);
	await expect(
		adminClient.mutation(api.users.organization.groups.save, {
			name: "Web",
			description: "Duplicate",
		}),
	).rejects.toThrow(/allerede i bruk/);
	await adminClient.mutation(api.users.organization.groups.save, update);
	expect(await t.run((ctx) => ctx.db.get(groupId))).toMatchObject({ leader: admin._id });
	await adminClient.mutation(api.users.organization.groups.save, {
		groupId,
		name: "Web",
		description: "Updated description",
		leader: null,
	});
	const periodId = await t.run((ctx) =>
		ctx.db.insert("admissionPeriods", buildPeriodFields(admin._id)),
	);
	await t.run((ctx) =>
		ctx.db.insert("admissionApplications", {
			periodId,
			userId: student._id,
			group: groupId,
			availability: [],
			status: "draft",
			revision: 1,
			decisionRevision: 0,
			decision: "pending",
			offerStatus: "none",
		}),
	);
	await expect(
		adminClient.mutation(api.users.organization.groups.save, { ...update, name: "Renamed" }),
	).rejects.toThrow(/kan ikke endres/);
	expect((await t.run((ctx) => ctx.db.get(groupId)))?.leader).toBeUndefined();
	await expect(
		adminClient.mutation(api.users.organization.groups.remove, { groupId }),
	).rejects.toThrow(/Flytt medlemmer/);
	await expect(adminClient.query(api.users.organization.groups.list, {})).resolves.toMatchObject([
		{ _id: groupId, name: "Web", description: "Updated description" },
	]);
});

describe("shared address", () => {
	async function setupGroup() {
		const { t } = await setup();
		const admin = await insertUser(t, "admin@ifinavet.no");
		await grantRole(t, admin._id, "admin");
		const save = (group: { email?: string; groupId?: Id<"internalGroups"> }) =>
			asUser(t, admin).mutation(api.users.organization.groups.save, {
				name: "Web",
				description: "",
				...group,
			});
		const getAddress = async (id: Id<"internalGroups">) =>
			(await t.run((ctx) => ctx.db.get(id)))?.email;
		return { t, save, getAddress };
	}

	it("is saved, kept and removed", async () => {
		const { save, getAddress } = await setupGroup();
		const groupId = await save({ email: " Web@ifinavet.no " });
		expect(await getAddress(groupId)).toBe("web@ifinavet.no");
		await save({ groupId });
		expect(await getAddress(groupId)).toBe("web@ifinavet.no");
		await save({ groupId, email: "" });
		expect(await getAddress(groupId)).toBeUndefined();
	});

	it.each([
		["another domain", "web@annet.invented"],
		["a lookalike domain", "web@ifinavet.no.invented"],
		["an invalid address", "web"],
		["the address of a person", "admin@ifinavet.no"],
		["the address of an account", "kari@ifinavet.no"],
	])("cannot be %s", async (_name, email) => {
		const { t, save } = await setupGroup();
		await t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				workspaceEmail: "kari@ifinavet.no",
				stage: "active",
				google: "existing",
				updatedAt: 1,
			}),
		);
		await expect(save({ email })).rejects.toThrow();
		expect(await t.run((ctx) => ctx.db.query("internalGroups").collect())).toEqual([]);
	});
});
