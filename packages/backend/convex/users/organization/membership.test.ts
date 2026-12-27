import { beforeEach, describe, expect, it } from "vitest";
import { insertInternalGroup } from "../../../test/admissions-fixtures";
import {
	asUser,
	grantRole,
	insertInternal,
	insertUser,
	refusalMessageFrom,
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

beforeEach(async () => {
	({ t } = await setup());
	admin = await insertUser(t, "admin@ifinavet.no");
	await grantRole(t, admin._id, "admin");
	superAdmin = await insertUser(t, "web@ifinavet.no");
	await grantRole(t, superAdmin._id, "super-admin");
	member = await insertUser(t, "per@ifinavet.no");
	await grantRole(t, member._id, "internal");
	memberId = await insertInternal(t, member._id, "Intern", { group: undefined });
	webId = await insertInternalGroup(t, "Webteamet");
});

const assign = (group: string, caller = admin) =>
	asUser(t, caller).mutation(mutations.updateInternal, { id: memberId, group });
const rename = (name: string, caller = admin, groupId = webId) =>
	asUser(t, caller).mutation(groups.save, { groupId, name, description: "" });
const stored = () => t.run((ctx) => ctx.db.get(memberId));
const shownGroup = async () =>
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
		expect((await stored())?.groupId).toBe(webId);
		expect(await stored()).not.toHaveProperty("group");
		expect(await shownGroup()).toBe("Webteamet");
	});

	it("clears the group", async () => {
		await assign("Webteamet");
		await assign("");
		expect(await stored()).not.toHaveProperty("groupId");
		expect(await shownGroup()).toBe("");
	});

	it.each([
		["a member", () => assign("webteamet")],
		["a board member", () => takePosition("webteamet")],
		["a new member", () => invite("webteamet")],
	])("refuses an unknown group for %s", async (_who, choose) => {
		expect(await refusalMessageFrom(choose())).toBe(
			"Gruppen «webteamet» finnes ikke. Legg den til under Grupper først.",
		);
		expect(await stored()).not.toHaveProperty("groupId");
	});

	it("refuses a deleted group", async () => {
		await asUser(t, admin).mutation(groups.remove, { groupId: webId });
		expect(await refusalMessageFrom(assign("Webteamet"))).toContain("finnes ikke");
	});

	it("keeps an old name when only the position changes", async () => {
		await t.run((ctx) => ctx.db.patch(memberId, { group: "Ledergruppen" }));
		await takePosition("Ledergruppen");
		expect(await stored()).toMatchObject({ position: "Webansvarlig", group: "Ledergruppen" });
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
		expect(await shownGroup()).toBe("Webgruppen");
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
		expect(await asUser(t, member).query(semesterPlanning.access.myRights, {})).toEqual({
			canPlan: false,
			canManageAccess: false,
		});
	});
});

describe("deleting a group", () => {
	it.each([
		["a member", () => assign("Webteamet")],
		["a new member", () => invite("Webteamet")],
	])("is refused while %s is in it", async (_who, join) => {
		await join();
		expect(
			await refusalMessageFrom(asUser(t, admin).mutation(groups.remove, { groupId: webId })),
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
		expect(await stored()).toMatchObject({ position: "Webansvarlig", groupId: webId });
	});

	it("has to be undone before its removed member comes back", async () => {
		await assign("Webteamet");
		const { deletionId } = await asUser(t, admin).mutation(mutations.removeInternal, {
			id: memberId,
		});
		await asUser(t, admin).mutation(groups.remove, { groupId: webId });
		expect(
			await refusalMessageFrom(asUser(t, admin).mutation(deletions.mutations.undo, { deletionId })),
		).toBe("Gruppen «Webteamet» er slettet i mellomtiden. Gjenopprett den først.");
	});
});

describe("a group stored as text", () => {
	beforeEach(() => t.run((ctx) => ctx.db.patch(memberId, { group: "Webteamet" })));

	it("keeps showing", async () => {
		expect(await shownGroup()).toBe("Webteamet");
	});

	it("becomes a reference when saved again", async () => {
		await assign("Webteamet");
		expect((await stored())?.groupId).toBe(webId);
		expect(await stored()).not.toHaveProperty("group");
	});

	it("keeps the group from being renamed or deleted", async () => {
		expect(await refusalMessageFrom(rename("Webgruppen"))).toContain("kan ikke endres");
		expect(
			await refusalMessageFrom(asUser(t, admin).mutation(groups.remove, { groupId: webId })),
		).toContain("Flytt medlemmer");
	});
});
