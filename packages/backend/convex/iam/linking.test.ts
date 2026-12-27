import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertInternalGroup } from "../../test/admissions-fixtures";
import {
	asUser,
	grantRole,
	insertInternal,
	insertUser,
	refusalMessageFrom,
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
import { insertInternalMember, memberAccountFor } from "../../test/iamMembers";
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

function formerAccount(fields: { workspaceEmail: string }) {
	return t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			...fields,
			uioEmail: "perha@uio.no",
			firstName: "Per",
			lastName: "Hansen",
			group: "Webgruppen",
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
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		directories.slackUsers.push({ id: "U1", email: "per.hansen@ifinavet.no", name: "Per Hansen" });

		await addUioEmail(internalId, " PerHa@UiO.no ");

		expect(await memberAccountFor(t, user._id)).toMatchObject({
			workspaceEmail: "per.hansen@ifinavet.no",
			uioEmail: "perha@uio.no",
			stage: "active",
			google: "existing",
			group: "Bedrift",
			slackUserId: "U1",
		});
		expect(directories.calls.filter((call) => call.url.includes("googleapis.com"))).toEqual([]);
		expect(emails).not.toHaveBeenCalled();
	});

	it("does not link a Slack member who only has the UiO address", async () => {
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		directories.slackUsers.push({ id: "U9", email: "perha@uio.no", name: "Per Hansen" });

		await addUioEmail(internalId, "perha@uio.no");

		expect((await memberAccountFor(t, user._id))?.slackUserId).toBeUndefined();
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
		expect(await memberAccountFor(t, user._id)).toMatchObject({ uioEmail: "perhan@uio.no" });
	});

	it("marks Google as not applicable for members whose address is outside the domain", async () => {
		const { user, internalId } = await insertInternalMember(t, "per@gmail.com");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await memberAccountFor(t, user._id)).toMatchObject({ google: "not_applicable" });
	});

	it("leaves a former account with the same UiO address intact and gives the member their own", async () => {
		const formerId = await formerAccount({ workspaceEmail: "gammel@ifinavet.no" });
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await memberAccountFor(t, user._id)).toMatchObject({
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
		const formerId = await formerAccount({ workspaceEmail: "gammel@ifinavet.no" });
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		await addUioEmail(internalId, "perhan@uio.no");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await memberAccountFor(t, user._id)).toMatchObject({
			uioEmail: "perha@uio.no",
			stage: "active",
		});
		expect((await t.run((ctx) => ctx.db.get(formerId)))?.uioEmail).toBeUndefined();
	});

	it("reopens the member's own former account and keeps its Google and Slack ids", async () => {
		const formerId = await formerAccount({ workspaceEmail: "per.hansen@ifinavet.no" });
		const { user, internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		await addUioEmail(internalId, "perha@uio.no");

		expect(await memberAccountFor(t, user._id)).toMatchObject({
			_id: formerId,
			stage: "active",
			googleUserId: "G-OLD",
			slackUserId: "U-OLD",
		});
	});

	it("refuses an address that is not a UiO address", async () => {
		const { internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");

		expect(
			await refusalMessageFrom(
				asUser(t, admin).mutation(api.iam.mutations.addUioEmail, {
					internalId,
					uioEmail: "per@gmail.com",
				}),
			),
		).toBe("Bruk UiO-adressen, den som slutter på uio.no.");
	});

	it("refuses an address that belongs to another member", async () => {
		const { internalId } = await insertInternalMember(t, "per.hansen@ifinavet.no");
		const other = await insertInternalMember(t, "kari@ifinavet.no");
		await addUioEmail(other.internalId, "perha@uio.no");

		expect(
			await refusalMessageFrom(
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
			await refusalMessageFrom(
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
		const rights = (right: "super-admin" | "admin") =>
			asUser(t, workspaceLogin).query(api.auth.accessRights.checkRights, { right: [right] });

		expect(await rights("super-admin")).toBe(false);
		expect(await rights("admin")).toBe(true);
	});

	describe("for a member with more rights than the caller", () => {
		const link = (caller: TestUser, internalId: Id<"internals">) =>
			asUser(t, caller).mutation(api.iam.mutations.addUioEmail, {
				internalId,
				uioEmail: "perha@uio.no",
			});

		async function insertMember(position: string, role: "internal" | "editor" | "admin") {
			const user = await insertUser(t, "per.hansen@ifinavet.no");
			await grantRole(t, user._id, role);
			return { user, internalId: await insertInternal(t, user._id, position) };
		}

		it.each([
			["Leder", "internal"],
			["Leder", "admin"],
			["Intern", "admin"],
			["Intern", "editor"],
		] as const)("refuses an admin: %s with role %s", async (position, role) => {
			const { user, internalId } = await insertMember(position, role);
			const accomplice = await insertUser(t, "perha@uio.no");

			await expect(link(admin, internalId)).rejects.toThrow("Unauthorized");
			expect(await memberAccountFor(t, user._id)).toBeNull();
			expect(await hasInternalAccess(accomplice)).toBe(false);
		});

		it("lets a super-admin link a board member, whose UiO login keeps working", async () => {
			const { internalId } = await insertMember("Leder", "internal");
			const superAdmin = await insertUser(t, "sjef@ifinavet.no");
			await grantRole(t, superAdmin._id, "super-admin");
			const uioLogin = await insertUser(t, "perha@uio.no");

			await link(superAdmin, internalId);

			const members = await asUser(t, uioLogin).query(
				api.users.organization.queries.getAllInternals,
				{},
			);
			expect(members.find(({ _id }) => _id === internalId)?.isSelf).toBe(true);
		});

		it("lets a board member with the admin role link their own address", async () => {
			const { user, internalId } = await insertMember("Leder", "admin");

			await link(user, internalId);

			expect(await memberAccountFor(t, user._id)).toMatchObject({ uioEmail: "perha@uio.no" });
		});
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
