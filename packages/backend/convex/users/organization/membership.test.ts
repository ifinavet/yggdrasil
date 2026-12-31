import { beforeEach, describe, expect, it } from "vitest";
import { insertInternalGroup } from "../../../test/admissions-fixtures";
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
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const { deletions, iam, semesterPlanning } = api;
const { former, groups, mutations, queries } = api.users.organization;

let t: TestBackend;
let admin: TestUser;
let superAdmin: TestUser;
let member: TestUser;
let memberId: Id<"internals">;
let webId: Id<"internalGroups">;
let webLeadId: Id<"boardPositions">;

beforeEach(async () => {
	({ t } = await setup());
	admin = await insertUser(t, "admin@ifinavet.no");
	await grantRole(t, admin._id, "admin");
	superAdmin = await insertUser(t, "web@ifinavet.no");
	await grantRole(t, superAdmin._id, "super-admin");
	member = await insertUser(t, "per@ifinavet.no");
	await grantRole(t, member._id, "internal");
	memberId = await insertInternal(t, member._id, "Intern");
	webId = await insertInternalGroup(t, "Webteamet");
	webLeadId = await insertPosition(t, "Webansvarlig");
});

const assign = (group: string, caller = admin) =>
	asUser(t, caller).mutation(mutations.updateInternal, { id: memberId, group });
const rename = (name: string, caller = admin, groupId = webId) =>
	asUser(t, caller).mutation(groups.save, { groupId, name, description: "" });
const loadMember = () => t.run((ctx) => ctx.db.get(memberId));
const findShownGroup = async () =>
	(await asUser(t, admin).query(queries.getAllInternals, {})).find(({ _id }) => _id === memberId)
		?.group;
const invite = (group: string) =>
	asUser(t, admin).mutation(iam.mutations.startOnboarding, {
		firstName: "Kari",
		lastName: "Ny",
		uioEmail: "karin@uio.no",
		workspaceEmail: "kari.ny@ifinavet.no",
		group,
	});
const takePosition = (group: string) =>
	asUser(t, superAdmin).mutation(mutations.upsertBoardMember, {
		id: memberId,
		userId: member._id,
		position: "Webansvarlig",
		group,
		role: "admin",
	});

describe("choosing a group", () => {
	it("stores a reference and shows its name", async () => {
		await assign("Webteamet");
		expect((await loadMember())?.groupId).toBe(webId);
		expect(await findShownGroup()).toBe("Webteamet");
	});

	it("clears the group", async () => {
		await assign("Webteamet");
		await assign("");
		expect(await loadMember()).not.toHaveProperty("groupId");
		expect(await findShownGroup()).toBe("");
	});

	it.each([
		["a member", () => assign("webteamet")],
		["a board member", () => takePosition("webteamet")],
		["a new member", () => invite("webteamet")],
	])("refuses an unknown group for %s", async (_name, choose) => {
		expect(await getRefusalMessage(choose())).toBe(
			"Gruppen «webteamet» finnes ikke. Legg den til under Grupper først.",
		);
		expect(await loadMember()).not.toHaveProperty("groupId");
	});

	it("refuses a deleted group", async () => {
		await asUser(t, admin).mutation(groups.remove, { groupId: webId });
		expect(await getRefusalMessage(assign("Webteamet"))).toContain("finnes ikke");
	});

	it("follows a new member until they sign in", async () => {
		await invite("Webteamet");
		await rename("Webgruppen");
		const [pending] = await asUser(t, admin).query(queries.getPendingMembers, {});
		expect(pending?.group).toBe("Webgruppen");
	});
});

describe("renaming a group", () => {
	it("follows its members", async () => {
		await assign("Webteamet");
		await rename("Webgruppen");
		expect(await findShownGroup()).toBe("Webgruppen");
	});

	it("follows removed members", async () => {
		await assign("Webteamet");
		await asUser(t, admin).mutation(mutations.removeInternal, { id: memberId });
		await rename("Webgruppen");
		const [removed] = await asUser(t, admin).query(former.list, {});
		expect(removed?.group).toBe("Webgruppen");
	});

	it("gives nobody plan access, whatever the name", async () => {
		await assign("Webteamet");
		await rename("Styret");
		expect(await asUser(t, member).query(semesterPlanning.access.getPlanningRights, {})).toEqual({
			canPlan: false,
			canManageAccess: false,
		});
	});
});

describe("deleting a group", () => {
	it.each([
		["a member", () => assign("Webteamet")],
		["a new member", () => invite("Webteamet")],
	])("is refused while %s is in it", async (_name, join) => {
		await join();
		expect(
			await getRefusalMessage(asUser(t, admin).mutation(groups.remove, { groupId: webId })),
		).toContain("Flytt medlemmer");
	});

	it("leaves its name on removed members", async () => {
		await assign("Webteamet");
		await asUser(t, admin).mutation(mutations.removeInternal, { id: memberId });
		await asUser(t, admin).mutation(groups.remove, { groupId: webId });
		const [removed] = await asUser(t, admin).query(former.list, {});
		expect(removed?.group).toBe("Webteamet");
	});

	it("lets a member linked to it take a position", async () => {
		await asUser(t, admin).mutation(groups.remove, { groupId: webId });
		await t.run((ctx) => ctx.db.patch(memberId, { groupId: webId }));
		await takePosition("Webteamet");
		expect(await loadMember()).toMatchObject({ positionId: webLeadId, groupId: webId });
	});

	it("has to be undone before its removed member comes back", async () => {
		await assign("Webteamet");
		const { deletionId } = await asUser(t, admin).mutation(mutations.removeInternal, {
			id: memberId,
		});
		await asUser(t, admin).mutation(groups.remove, { groupId: webId });
		expect(
			await getRefusalMessage(asUser(t, admin).mutation(deletions.mutations.undo, { deletionId })),
		).toBe("Gruppen «Webteamet» er slettet i mellomtiden. Gjenopprett den først.");
	});
});
