import type { UserJSON } from "@clerk/backend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertInternalGroup } from "../../../test/admissions-fixtures";
import {
	asUser,
	DAY_IN_MS,
	grantRole,
	insertInternal,
	insertUser,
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
import type { Id } from "../../_generated/dataModel";

const { contact, former, mutations, queries } = api.users.organization;
const { purgeExpiredMembers } = internal.users.organization.former;
const EMAIL = "per.hansen@ifinavet.no";
const CONTACT = { phone: "+4741234567", birthDate: "2002-02-28" };
const REMOVED = new Date("2027-02-01T12:00:00Z");

let t: TestBackend;
let admin: TestUser;
let member: TestUser;
let memberId: Id<"internals">;

beforeEach(async () => {
	vi.useFakeTimers();
	vi.setSystemTime(REMOVED);
	({ t } = await setup());
	admin = await insertUser(t, "leder@ifinavet.no");
	await grantRole(t, admin._id, "admin");
	await insertInternalGroup(t, "Bedrift");
	member = await insertUser(t, EMAIL, { firstName: "Per", lastName: "Hansen" });
	await grantRole(t, member._id, "internal");
	const groupId = await insertInternalGroup(t, "Web");
	memberId = await insertInternal(t, member._id, "Intern", { groupId, contact: CONTACT });
	await configureGoogle();
	configureSlack();
	fakeDirectories().google.set(EMAIL, { name: "Per Hansen", suspended: false });
	spyOnWelcomeEmails();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

async function remove() {
	await asUser(t, admin).mutation(mutations.removeInternal, { id: memberId });
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

const restartOnboarding = () =>
	asUser(t, admin).mutation(api.iam.mutations.startOnboarding, {
		firstName: "Per",
		lastName: "Hansen",
		uioEmail: "perha@uio.no",
		workspaceEmail: EMAIL,
		group: "Bedrift",
	});

const list = (caller = admin) => asUser(t, caller).query(former.list, {});
const loadInternals = () => t.run((ctx) => ctx.db.query("internals").collect());
const loadInternalContacts = async () =>
	(await asUser(t, admin).query(queries.getAllInternals, {})).map(({ group, contact }) => ({
		group,
		contact,
	}));

const loadPendingMembers = (caller = admin) =>
	asUser(t, caller).query(queries.getPendingMembers, {});

async function invite() {
	await asUser(t, admin).mutation(api.iam.mutations.startOnboarding, {
		firstName: "Kari",
		lastName: "Ny",
		uioEmail: "karin@uio.no",
		workspaceEmail: "kari.ny@ifinavet.no",
		group: "Bedrift",
	});
	const [invited] = await loadPendingMembers();
	if (!invited) throw new Error("Expected a pending member.");
	return invited;
}

const savePhone = (caller: TestUser, memberId: Id<"memberAccounts">) =>
	asUser(t, caller).mutation(contact.save, { memberId, field: "phone", value: "41234567" });

describe("pending members", () => {
	it("shows them to every internal before they sign in", async () => {
		await invite();
		expect(await loadPendingMembers(member)).toEqual([
			expect.objectContaining({
				fullName: "Kari Ny",
				group: "Bedrift",
				email: "kari.ny@ifinavet.no",
				contact: {},
			}),
		]);
		const outsider = await insertUser(t, "student@uio.no");
		await expect(loadPendingMembers(outsider)).rejects.toThrow("Unauthorized");
	});

	it("takes their details along on the first sign-in", async () => {
		const { _id } = await invite();
		await savePhone(admin, _id);
		expect(await loadPendingMembers()).toMatchObject([{ contact: { phone: "+4741234567" } }]);

		await t.mutation(internal.users.clerk.mutations.upsertFromClerk, {
			data: {
				id: "kari",
				email_addresses: [{ id: "email-1", email_address: "kari.ny@ifinavet.no" }],
				primary_email_address_id: "email-1",
				first_name: "Kari",
				last_name: "Ny",
				image_url: "",
				locked: false,
			} as unknown as UserJSON,
		});

		expect(await loadPendingMembers()).toEqual([]);
		expect(await loadInternalContacts()).toContainEqual({
			group: "Bedrift",
			contact: { phone: "+4741234567" },
		});
		const account = await t.run((ctx) => ctx.db.get(_id));
		expect(account).not.toHaveProperty("contact");
		expect(account).not.toHaveProperty("contactHistory");
	});

	it("only lets admins edit them, and only until they are cancelled", async () => {
		const { _id } = await invite();
		await expect(savePhone(member, _id)).rejects.toThrow("Unauthorized");
		await savePhone(admin, _id);

		await asUser(t, admin).mutation(api.iam.mutations.cancelOnboarding, { accountId: _id });
		expect(await loadPendingMembers()).toEqual([]);
		expect(await t.run((ctx) => ctx.db.get(_id))).not.toHaveProperty("contact");
		await expect(savePhone(admin, _id)).rejects.toThrow("Fant ikke det interne medlemmet.");
	});
});

describe("former members", () => {
	it("lists removed members without their contact details", async () => {
		expect(await list()).toEqual([]);
		await remove();

		const members = await list();
		expect(members).toMatchObject([
			{ firstName: "Per", lastName: "Hansen", workspaceEmail: EMAIL, group: "Web" },
		]);
		expect(members[0]).not.toHaveProperty("contact");
		expect(await loadInternalContacts()).toEqual([]);
	});

	it.each(["internal", "editor"] as const)("is closed to %s", async (role) => {
		const caller = await insertUser(t, `${role}@ifinavet.no`);
		await grantRole(t, caller._id, role);
		await expect(list(caller)).rejects.toThrow("Unauthorized");
		await expect(t.query(former.list, {})).rejects.toThrow();
	});

	it("gives the contact details back when someone returns a year later", async () => {
		await remove();
		vi.setSystemTime(REMOVED.getTime() + 365 * DAY_IN_MS);
		await restartOnboarding();

		expect(await loadInternalContacts()).toEqual([{ group: "Bedrift", contact: CONTACT }]);
		expect(await list()).toEqual([]);
		expect(await loadInternals()).toHaveLength(1);
	});

	it("starts a returning member without details after they are erased", async () => {
		await remove();
		vi.setSystemTime(REMOVED.getTime() + 3 * 365 * DAY_IN_MS);
		await t.mutation(purgeExpiredMembers, {});
		await restartOnboarding();

		expect(await loadInternalContacts()).toEqual([{ group: "Bedrift", contact: {} }]);
	});

	it("erases after two years and never touches current members", async () => {
		await insertInternal(t, admin._id, "Leder", { contact: CONTACT });
		await remove();

		vi.setSystemTime(new Date("2029-02-01T11:59:00Z"));
		await t.mutation(purgeExpiredMembers, {});
		expect(await loadInternals()).toHaveLength(2);

		vi.setSystemTime(new Date("2029-02-01T12:05:00Z"));
		await t.mutation(purgeExpiredMembers, {});
		expect((await loadInternals()).map(({ userId }) => userId)).toEqual([admin._id]);
		expect(await list()).toEqual([]);
	});

	it("erases at once when the person deletes their account", async () => {
		await remove();
		await t.mutation(internal.users.clerk.mutations.deleteFromClerk, {
			clerkUserId: member.externalId,
		});
		expect(await loadInternals()).toEqual([]);
		expect(await list()).toEqual([]);
	});
});
