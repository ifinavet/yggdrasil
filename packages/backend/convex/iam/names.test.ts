import type { UserJSON } from "@clerk/backend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asUser, grantRole, insertUser, setup, type TestBackend } from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { PENDING_NAME } from "../users/names";

const TYPED = { firstName: "Kari", lastName: "Skrevet" };

const insertAccount = (t: TestBackend, fields: Partial<Doc<"memberAccounts">> = {}) =>
	t.run((ctx) =>
		ctx.db.insert("memberAccounts", {
			workspaceEmail: "kari@ifinavet.no",
			...TYPED,
			group: "Bedrift",
			stage: "onboarding",
			google: "pending",
			updatedAt: 0,
			...fields,
		}),
	);

const stored = async (t: TestBackend, id: Id<"memberAccounts">) => {
	const account = await t.run((ctx) => ctx.db.get(id));
	return [account?.firstName, account?.lastName];
};

const shown = async (t: TestBackend, accountId: Id<"memberAccounts">) => {
	const account = await t.query(internal.iam.internal.account, { accountId });
	return `${account?.firstName} ${account?.lastName}`;
};

async function admin(t: TestBackend, role: "admin" | "super-admin" = "super-admin") {
	const user = await insertUser(t, "leder@example.test");
	await grantRole(t, user._id, role);
	return asUser(t, user);
}

const signIn = (t: TestBackend, lastName: string) =>
	t.mutation(internal.users.clerk.mutations.upsertFromClerk, {
		data: {
			id: "kari",
			email_addresses: [{ id: "email-1", email_address: "kari@ifinavet.no" }],
			primary_email_address_id: "email-1",
			first_name: "Kari",
			last_name: lastName,
			image_url: "",
			locked: false,
		} as unknown as UserJSON,
	});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("account name", () => {
	it("is the typed one until a user signs in, then the user's own", async () => {
		const { t } = await setup();
		const client = await admin(t);
		const accountId = await insertAccount(t);
		const pending = await client.query(api.users.organization.queries.getPendingMembers, {});
		expect(pending.map(({ fullName }) => fullName)).toEqual(["Kari Skrevet"]);

		await signIn(t, "Egen");
		expect(await stored(t, accountId)).toEqual([undefined, undefined]);
		expect(await shown(t, accountId)).toBe("Kari Egen");
		await signIn(t, "Ny");
		expect(await shown(t, accountId)).toBe("Kari Ny");
	});
});

describe("dropAll", () => {
	it.each([
		["keeps the user's name", { firstName: "Kari", lastName: "Egen" }, "Kari Egen"],
		["fills an empty user", { firstName: "", lastName: "" }, "Kari Skrevet"],
		[
			"fills an unfinished user",
			{ firstName: PENDING_NAME, lastName: PENDING_NAME },
			"Kari Skrevet",
		],
	])("%s", async (_case, name, expected) => {
		const { t } = await setup();
		const client = await admin(t);
		const { _id: userId } = await insertUser(t, "kari@ifinavet.no", name);
		const accountId = await insertAccount(t, { userId, stage: "active" });

		await client.mutation(api.iam.names.dropAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await stored(t, accountId)).toEqual([undefined, undefined]);
		expect(await shown(t, accountId)).toBe(expected);
	});

	it("keeps the typed name without a user", async () => {
		const { t } = await setup();
		const client = await admin(t);
		const { _id: userId } = await insertUser(t, "borte@ifinavet.no");
		await t.run((ctx) => ctx.db.delete(userId));
		const ids = [await insertAccount(t), await insertAccount(t, { userId, stage: "offboarded" })];

		await client.mutation(api.iam.names.dropAll, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		for (const id of ids) {
			expect(await stored(t, id)).toEqual(["Kari", "Skrevet"]);
			expect(await shown(t, id)).toBe("Kari Skrevet");
		}
	});

	it("refuses an admin", async () => {
		const { t } = await setup();
		const client = await admin(t, "admin");
		await expect(client.mutation(api.iam.names.dropAll, {})).rejects.toThrow("Unauthorized");
	});
});
