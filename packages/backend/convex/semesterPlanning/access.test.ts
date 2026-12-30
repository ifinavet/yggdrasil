import { describe, expect, it } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertPosition,
	insertUser,
	setup,
	type TestBackend,
	type TestUser,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { AccessRole } from "../auth/accessRights";

const access = api.semesterPlanning.access;

async function insertInternalMember(
	t: TestBackend,
	email: string,
	position: string,
	role: AccessRole = "internal",
) {
	const user = await insertUser(t, email);
	await grantRole(t, user._id, role);
	const internalId = await insertInternal(t, user._id, position);
	return { ...user, internalId };
}

async function fetchRights(t: TestBackend, user: TestUser) {
	return await asUser(t, user).query(access.getPlanningRights, {});
}

function createSemester(t: TestBackend, user: TestUser) {
	return asUser(t, user).mutation(api.semesterPlanning.semesters.mutations.create, {
		year: 2030,
		term: "spring",
	});
}

describe("semester plan access", () => {
	it("lets the board, its linked logins and super-admins plan, and refuses editors and admins", async () => {
		const { t } = await setup();
		const leader = await insertInternalMember(t, "leder@ifinavet.no", "Leder");
		const editor = await insertInternalMember(t, "editor@ifinavet.no", "Intern", "editor");
		const admin = await insertInternalMember(t, "admin@ifinavet.no", "Intern", "admin");
		const superAdmin = await insertUser(t, "web@ifinavet.no");
		await grantRole(t, superAdmin._id, "super-admin");
		const personal = await insertUser(t, "kari.nordmann@uio.no");
		await t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				workspaceEmail: "leder@ifinavet.no",
				uioEmail: "kari.nordmann@uio.no",
				firstName: "Kari",
				lastName: "Nordmann",
				stage: "active",
				google: "existing",
				userId: leader._id,
				updatedAt: Date.now(),
			}),
		);

		for (const user of [leader, superAdmin, personal]) {
			expect(await fetchRights(t, user)).toEqual({ canPlan: true, canManageAccess: true });
		}
		await expect(createSemester(t, leader)).resolves.toBeDefined();
		const roleless = await insertUser(t, "uten-rolle@ifinavet.no");
		await insertInternal(t, roleless._id, "Leder");
		const oldGroup = await insertUser(t, "gruppe@ifinavet.no");
		await grantRole(t, oldGroup._id, "internal");
		await insertInternal(t, oldGroup._id, "Intern");

		for (const user of [editor, admin, roleless, oldGroup]) {
			expect(await fetchRights(t, user)).toEqual({ canPlan: false, canManageAccess: false });
			expect(await getRefusalMessage(createSemester(t, user))).toContain("Unauthorized");
		}
	});

	it("lets the board give and take away access to plan, but not to manage access", async () => {
		const { t } = await setup();
		const leader = await insertInternalMember(t, "leder@ifinavet.no", "Leder");
		const member = await insertInternalMember(t, "kari@ifinavet.no", "Intern");

		await asUser(t, leader).mutation(access.setPlanners, { internalIds: [member.internalId] });
		expect(await fetchRights(t, member)).toEqual({ canPlan: true, canManageAccess: false });
		await expect(createSemester(t, member)).resolves.toBeDefined();
		expect(
			await getRefusalMessage(asUser(t, member).mutation(access.setPlanners, { internalIds: [] })),
		).toContain("Unauthorized");

		await asUser(t, leader).mutation(access.setPlanners, { internalIds: [] });
		expect(await fetchRights(t, member)).toEqual({ canPlan: false, canManageAccess: false });
	});

	it("follows the board position when someone is appointed and steps down", async () => {
		const { t } = await setup();
		const admin = await insertInternalMember(t, "admin@ifinavet.no", "Intern", "admin");
		const superAdmin = await insertUser(t, "web@ifinavet.no");
		await grantRole(t, superAdmin._id, "super-admin");
		await insertPosition(t, "Leder");
		const { upsertBoardMember, vacatePosition } = api.users.organization.mutations;
		const appointment = {
			id: admin.internalId,
			userId: admin._id,
			position: "Leder",
			group: "",
			role: "admin",
		} as const;

		expect(
			await getRefusalMessage(asUser(t, admin).mutation(upsertBoardMember, appointment)),
		).toContain("Unauthorized");
		expect(await fetchRights(t, admin)).toEqual({ canPlan: false, canManageAccess: false });

		await asUser(t, superAdmin).mutation(upsertBoardMember, appointment);
		expect(await fetchRights(t, admin)).toEqual({ canPlan: true, canManageAccess: true });

		await asUser(t, superAdmin).mutation(vacatePosition, { id: admin.internalId });
		expect(await fetchRights(t, admin)).toEqual({ canPlan: false, canManageAccess: false });
	});
});
