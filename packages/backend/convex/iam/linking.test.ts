import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertInternalGroup } from "../../test/admissions-fixtures";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertUser,
	setup,
	type TestBackend,
	type TestUser,
} from "../../test/fixtures";
import {
	configureGoogle,
	configureSlack,
	fakeDirectories,
	spyOnWelcomeEmails,
} from "../../test/iamFakes";
import { findMemberAccount, insertInternalMember } from "../../test/iamMembers";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";

let t: TestBackend;
let admin: TestUser;
let directories: ReturnType<typeof fakeDirectories>;
let emails: ReturnType<typeof spyOnWelcomeEmails>;

beforeEach(async () => {
	vi.useFakeTimers();
	({ t } = await setup());
	admin = await insertUser(t, "leder@ifinavet.no");
	await grantRole(t, admin._id, "admin");
	await configureGoogle();
	configureSlack();
	directories = fakeDirectories();
	emails = spyOnWelcomeEmails();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function addUioEmail(internalId: Id<"internals">, uioEmail: string) {
	await asUser(t, admin).mutation(api.iam.mutations.addUioEmail, { internalId, uioEmail });
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

function createFormerAccount(fields: { workspaceEmail: string }) {
	return t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			...fields,
			uioEmail: "perha@uio.no",
			firstName: "Per",
			lastName: "Hansen",
			stage: "offboarded",
			google: "suspended",
			googleUserId: "G-OLD",
			slackUserId: "U-OLD",
			updatedAt: 0,
		}),
	);
}

function hasInternalAccess(user: TestUser) {
	return asUser(t, user).query(api.auth.accessRights.checkRights, { right: ["internal"] });
}

describe("adding a UiO address to an existing internal member", () => {
	it("links the address to their ifinavet user without touching Google", async () => {
		const { user, internalId, groupId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		directories.slackUsers.push({ id: "U1", email: "per.hansen@ifinavet.no", name: "Per Hansen" });

		await addUioEmail(internalId, " PerHa@UiO.no ");

		expect(await findMemberAccount(t, user._id)).toMatchObject({
			workspaceEmail: "per.hansen@ifinavet.no",
			uioEmail: "perha@uio.no",
			stage: "active",
			google: "existing",
			groupId,
			slackUserId: "U1",
		});
		expect(directories.calls.filter((call) => call.url.includes("googleapis.com"))).toEqual([]);
		expect(emails).not.toHaveBeenCalled();
	});

	it("does not link a Slack member who only has the UiO address", async () => {
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		directories.slackUsers.push({ id: "U9", email: "perha@uio.no", name: "Per Hansen" });

		await addUioEmail(internalId, "perha@uio.no");

		expect((await findMemberAccount(t, user._id))?.slackUserId).toBeUndefined();
	});

	it("gives their UiO login the same access, and removing the member takes it from both", async () => {
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		const uioLogin = await insertUser(t, "perha@uio.no");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await hasInternalAccess(uioLogin)).toBe(true);

		await asUser(t, admin).mutation(api.users.organization.mutations.removeInternal, {
			id: internalId,
		});

		expect(await hasInternalAccess(user)).toBe(false);
		expect(await hasInternalAccess(uioLogin)).toBe(false);
	});

	it("updates the address on an account Bifrost already made", async () => {
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		await addUioEmail(internalId, "perha@uio.no");

		await addUioEmail(internalId, "perhan@uio.no");

		const accounts = await t.run((ctx) => ctx.db.query("memberAccounts").collect());
		expect(accounts).toHaveLength(1);
		expect(await findMemberAccount(t, user._id)).toMatchObject({ uioEmail: "perhan@uio.no" });
	});

	it("marks Google as not applicable for members whose address is outside the domain", async () => {
		const { user, internalId } = await insertInternalMember(t, "per@gmail.com");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await findMemberAccount(t, user._id)).toMatchObject({ google: "not_applicable" });
	});

	it("leaves a former account with the same UiO address intact and gives the member their own", async () => {
		const formerId = await createFormerAccount({ workspaceEmail: "gammel@ifinavet.no" });
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await findMemberAccount(t, user._id)).toMatchObject({
			workspaceEmail: "per.hansen@ifinavet.no",
			uioEmail: "perha@uio.no",
			stage: "active",
		});
		const former = await t.run((ctx) => ctx.db.get(formerId));
		expect(former).toMatchObject({
			workspaceEmail: "gammel@ifinavet.no",
			stage: "offboarded",
			google: "suspended",
			googleUserId: "G-OLD",
			slackUserId: "U-OLD",
		});
		expect(former?.uioEmail).toBeUndefined();
	});

	it("moves the address from a former account to a member who already has an account", async () => {
		const formerId = await createFormerAccount({ workspaceEmail: "gammel@ifinavet.no" });
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		await addUioEmail(internalId, "perhan@uio.no");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await findMemberAccount(t, user._id)).toMatchObject({
			uioEmail: "perha@uio.no",
			stage: "active",
		});
		expect((await t.run((ctx) => ctx.db.get(formerId)))?.uioEmail).toBeUndefined();
	});

	it("reopens the member's own former account and keeps its Google and Slack ids", async () => {
		const formerId = await createFormerAccount({ workspaceEmail: "per.hansen@ifinavet.no" });
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await findMemberAccount(t, user._id)).toMatchObject({
			_id: formerId,
			stage: "active",
			googleUserId: "G-OLD",
			slackUserId: "U-OLD",
		});
	});

	it("refuses an address that is not a UiO address", async () => {
		const { internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		expect(
			await getRefusalMessage(
				asUser(t, admin).mutation(api.iam.mutations.addUioEmail, {
					internalId,
					uioEmail: "per@gmail.com",
				}),
			),
		).toBe("Bruk UiO-adressen, den som slutter på uio.no.");
	});

	it("refuses an address that belongs to another member", async () => {
		const { internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		const secondMember = await insertInternalMember(t, "kari@ifinavet.no");
		await addUioEmail(secondMember.internalId, "perha@uio.no");

		expect(
			await getRefusalMessage(
				asUser(t, admin).mutation(api.iam.mutations.addUioEmail, {
					internalId,
					uioEmail: "perha@uio.no",
				}),
			),
		).toBe("perha@uio.no hører allerede til Per Hansen.");
	});

	it("refuses when the UiO login is already a separate internal member", async () => {
		const { internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		await insertInternalMember(t, "perha@uio.no");

		expect(
			await getRefusalMessage(
				asUser(t, admin).mutation(api.iam.mutations.addUioEmail, {
					internalId,
					uioEmail: "perha@uio.no",
				}),
			),
		).toBe("perha@uio.no er allerede internt medlem.");
	});

	it("never passes super-admin on to a linked login", async () => {
		const superAdmin = await insertUser(t, "sjef@uio.no");
		await grantRole(t, superAdmin._id, "super-admin");
		await insertInternalGroup(t, "Styret");

		await asUser(t, superAdmin).mutation(api.iam.mutations.startOnboarding, {
			firstName: "Sjef",
			lastName: "Sjefesen",
			workspaceEmail: "sjef@ifinavet.no",
			uioEmail: "sjef@uio.no",
			group: "Styret",
		});
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		const workspaceLogin = await insertUser(t, "sjef@ifinavet.no");
		const checkRight = (right: "super-admin" | "admin") =>
			asUser(t, workspaceLogin).query(api.auth.accessRights.checkRights, { right: [right] });

		expect(await checkRight("super-admin")).toBe(false);
		expect(await checkRight("admin")).toBe(true);
		expect(await asUser(t, workspaceLogin).query(api.auth.accessRights.currentRole, {})).toBe(
			"admin",
		);
	});

	it.each([
		["Leder", "internal", false],
		["Leder", "admin", true],
		["Leder", "super-admin", true],
		["Intern", "editor", false],
	] as const)("lets an admin link %s with role %s", async (position, role, isAdmin) => {
		const member = await insertUser(t, "per.hansen@ifinavet.no");
		await grantRole(t, member._id, role);
		const internalId = await insertInternal(t, member._id, position);
		const uioLogin = await insertUser(t, "perha@uio.no");

		await asUser(t, admin).mutation(api.iam.mutations.addUioEmail, {
			internalId,
			uioEmail: "perha@uio.no",
		});

		const checkRight = (right: "super-admin" | "admin") =>
			asUser(t, uioLogin).query(api.auth.accessRights.checkRights, { right: [right] });
		expect(await checkRight("admin")).toBe(isAdmin);
		expect(await checkRight("super-admin")).toBe(false);
	});

	it("refuses members without an admin role", async () => {
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		await expect(
			asUser(t, user).mutation(api.iam.mutations.addUioEmail, {
				internalId,
				uioEmail: "perha@uio.no",
			}),
		).rejects.toThrow();
	});
});

describe("searching for UiO users", () => {
	function search(query: string, user: TestUser = admin) {
		return asUser(t, user).query(api.iam.queries.searchUioUsers, { query });
	}

	it("finds UiO users by name or address and leaves out everyone else", async () => {
		const per = await insertUser(t, "perha@uio.no", { firstName: "Per", lastName: "Hansen" });
		await insertUser(t, "per.hansen@ifinavet.no", { firstName: "Per", lastName: "Hansen" });
		await insertUser(t, "kari@uio.no", { firstName: "Kari", lastName: "Nordmann" });
		const hit = { userId: per._id, email: "perha@uio.no", firstName: "Per", lastName: "Hansen" };

		expect(await search("per hansen")).toEqual([hit]);
		expect(await search("Hansen")).toEqual([hit]);
		expect(await search("perha@uio.no")).toEqual([hit]);
		expect(await search("per nordmann")).toEqual([]);
	});

	it("returns nothing for a blank query", async () => {
		await insertUser(t, "perha@uio.no", { firstName: "Per", lastName: "Hansen" });

		expect(await search("   ")).toEqual([]);
	});

	it("refuses members without an admin role", async () => {
		const { user } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		await expect(search("per", user)).rejects.toThrow();
	});
});
