import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	endUndoWindow,
	grantRole,
	insertInternal,
	insertUser,
	refusalMessageFrom,
	runLive,
	setup,
	type TestBackend,
	type TestUser,
} from "../../../test/fixtures";
import {
	configureGoogle,
	configureSlack,
	fakeDirectories,
	spyOnWelcomeEmails,
} from "../../../test/iamFakes";
import { api, internal } from "../../_generated/api";
import type { AccessRole } from "../../auth/accessRights";

const organization = api.users.organization;
const { undo } = api.deletions.mutations;
const EMAIL = "per.hansen@ifinavet.no";

let t: TestBackend;
let admin: TestUser;
let superAdmin: TestUser;
let directories: ReturnType<typeof fakeDirectories>;

beforeEach(async () => {
	vi.useFakeTimers();
	({ t } = await setup());
	admin = await insertUser(t, "leder@ifinavet.no");
	await grantRole(t, admin._id, "admin");
	superAdmin = await insertUser(t, "super@ifinavet.no");
	await grantRole(t, superAdmin._id, "super-admin");
	await configureGoogle();
	configureSlack();
	directories = fakeDirectories();
	directories.google.set(EMAIL, { name: "Per Hansen", suspended: false });
	spyOnWelcomeEmails();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function member(role: AccessRole = "internal") {
	const user = await insertUser(t, EMAIL, { firstName: "Per", lastName: "Hansen" });
	await grantRole(t, user._id, role);
	return { user, internalId: await insertInternal(t, user._id, "Intern") };
}

const hasAccess = (user: TestUser) =>
	asUser(t, user).query(api.auth.accessRights.checkRights, {
		right: ["super-admin", "admin", "editor", "internal"],
	});

const accounts = () => t.run((ctx) => ctx.db.query("memberAccounts").collect());

describe("undoing the removal of an internal member", () => {
	it("takes access away at once, and gives it back before Google is touched", async () => {
		const { user, internalId } = await member();
		const { deletionId } = await asUser(t, admin).mutation(organization.mutations.removeInternal, {
			id: internalId,
		});
		expect(await hasAccess(user)).toBe(false);
		expect(await runLive(t, (ctx) => ctx.db.get(internalId))).toBeNull();
		expect(await accounts()).toEqual([]);

		await asUser(t, admin).mutation(undo, { deletionId });
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await hasAccess(user)).toBe(true);
		expect(await runLive(t, (ctx) => ctx.db.get(internalId))).not.toBeNull();
		expect(await accounts()).toEqual([]);
		expect(directories.google.get(EMAIL)?.suspended).toBe(false);
	});

	it("starts the offboarding when the window has passed", async () => {
		const { internalId } = await member();
		await asUser(t, admin).mutation(organization.mutations.removeInternal, { id: internalId });
		expect(await accounts()).toEqual([]);

		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(directories.google.get(EMAIL)?.suspended).toBe(true);
		expect(await accounts()).toMatchObject([{ stage: "offboarded" }]);
	});

	it("needs the same right as granting the role", async () => {
		const { user, internalId } = await member("editor");
		const { deletionId } = await asUser(t, superAdmin).mutation(
			organization.mutations.removeInternal,
			{ id: internalId },
		);

		for (const caller of [user, admin]) {
			expect(await refusalMessageFrom(asUser(t, caller).mutation(undo, { deletionId }))).toContain(
				"Unauthorized",
			);
		}
		await asUser(t, superAdmin).mutation(undo, { deletionId });
		expect(await hasAccess(user)).toBe(true);
	});

	it("wants the group back before the member", async () => {
		const groupId = await asUser(t, admin).mutation(organization.groups.save, {
			name: "Web",
			description: "",
		});
		const { internalId } = await member();
		await t.run((ctx) => ctx.db.patch(internalId, { group: "Web" }));
		const { deletionId } = await asUser(t, admin).mutation(organization.mutations.removeInternal, {
			id: internalId,
		});
		const group = await asUser(t, admin).mutation(organization.groups.remove, { groupId });
		if (!group) throw new Error("Expected the group to be deleted.");

		expect(await refusalMessageFrom(asUser(t, admin).mutation(undo, { deletionId }))).toBe(
			"Gruppen «Web» er slettet i mellomtiden. Gjenopprett den først.",
		);
		await asUser(t, admin).mutation(undo, { deletionId: group.deletionId });
		await asUser(t, admin).mutation(undo, { deletionId });
		expect(await runLive(t, (ctx) => ctx.db.get(internalId))).toMatchObject({ group: "Web" });
	});

	it("leaves someone who got access again in the window alone", async () => {
		const { user, internalId } = await member();
		const { deletionId } = await asUser(t, admin).mutation(organization.mutations.removeInternal, {
			id: internalId,
		});
		await asUser(t, superAdmin).mutation(api.auth.accessRights.upsertAccessRights, {
			userId: user._id,
			role: "internal",
		});

		expect(await refusalMessageFrom(asUser(t, admin).mutation(undo, { deletionId }))).toBe(
			"Personen har fått tilgang på nytt i mellomtiden.",
		);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(directories.google.get(EMAIL)?.suspended).toBe(false);
	});
});

describe("deleting an account with deleted rows", () => {
	it("erases them, so nothing can be undone", async () => {
		const { user, internalId } = await member();
		const { deletionId } = await asUser(t, admin).mutation(organization.mutations.removeInternal, {
			id: internalId,
		});

		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: user.externalId,
		});

		expect(await t.run((ctx) => ctx.db.get(internalId))).toBeNull();
		expect(await t.run((ctx) => ctx.db.query("accessRights").collect())).toHaveLength(2);
		expect(await refusalMessageFrom(asUser(t, superAdmin).mutation(undo, { deletionId }))).toBe(
			"Dataene er slettet for godt og kan ikke gjenopprettes.",
		);
		await endUndoWindow(t);
	});

	it("still closes the Google account of a member who was just removed", async () => {
		const { user, internalId } = await member();
		await asUser(t, admin).mutation(organization.mutations.removeInternal, { id: internalId });

		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: user.externalId,
		});
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(directories.google.get(EMAIL)?.suspended).toBe(true);
		expect(await accounts()).toMatchObject([{ workspaceEmail: EMAIL, stage: "offboarded" }]);
	});

	it("does not start the offboarding of a former member again", async () => {
		const { user, internalId } = await member();
		await asUser(t, admin).mutation(organization.mutations.removeInternal, { id: internalId });
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		const before = await accounts();
		expect(before).toHaveLength(1);

		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: user.externalId,
		});

		expect(await accounts()).toEqual(before);
	});

	it("leaves the Google account alone when the removal was undone", async () => {
		const { user, internalId } = await member();
		const { deletionId } = await asUser(t, admin).mutation(organization.mutations.removeInternal, {
			id: internalId,
		});
		await asUser(t, admin).mutation(undo, { deletionId });

		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: user.externalId,
		});
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(directories.google.get(EMAIL)?.suspended).toBe(false);
	});
});

describe("undoing the deletion of an arbeidsgruppe", () => {
	const save = (name: string) =>
		asUser(t, admin).mutation(organization.groups.save, { name, description: "" });
	const list = async () =>
		(await asUser(t, admin).query(organization.groups.list, {})).map(({ name }) => name);

	it("brings the group back unless its name is taken", async () => {
		const groupId = await save("Web");
		const receipt = await asUser(t, admin).mutation(organization.groups.remove, { groupId });
		if (!receipt) throw new Error("Expected the group to be deleted.");
		const { deletionId } = receipt;
		expect(await list()).toEqual([]);
		expect(await asUser(t, admin).mutation(organization.groups.remove, { groupId })).toBeNull();

		const newId = await save("Web");
		expect(await refusalMessageFrom(asUser(t, admin).mutation(undo, { deletionId }))).toBe(
			"Gruppenavnet er allerede i bruk.",
		);
		await asUser(t, admin).mutation(organization.groups.save, {
			groupId: newId,
			name: "Bedrift",
			description: "",
		});
		await asUser(t, admin).mutation(undo, { deletionId });
		expect(await list()).toEqual(["Bedrift", "Web"]);
	});
});
