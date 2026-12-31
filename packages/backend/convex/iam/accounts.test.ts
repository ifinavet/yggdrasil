import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertAccount, insertUser, setup } from "../../test/fixtures";
import type { Doc, Id } from "../_generated/dataModel";
import { buildActiveAccountFields, findContactEmail } from "./accounts";
import { isCurrentStage } from "./schema";

const user = {
	_id: "user1" as Id<"users">,
	_creationTime: 0,
	externalId: "clerk1",
	email: " Kari@IFInavet.no ",
	firstName: "Kari",
	lastName: "Nordmann",
	image: "",
	locked: false,
} satisfies Doc<"users">;

const details = {
	groupId: "group1" as Id<"internalGroups">,
	uioEmail: "kari@uio.no",
	previous: null,
	updatedAt: 1000,
};

beforeEach(() => {
	vi.stubEnv("GOOGLE_WORKSPACE_ADMIN_EMAIL", "admin@ifinavet.no");
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("buildActiveAccountFields", () => {
	it("describes a member who already has a workspace address", () => {
		expect(buildActiveAccountFields(user, details)).toEqual({
			workspaceEmail: "kari@ifinavet.no",
			uioEmail: "kari@uio.no",
			groupId: "group1",
			stage: "active",
			google: "existing",
			userId: "user1",
			updatedAt: 1000,
		});
	});

	it("leaves Google out for an address outside the workspace", () => {
		const outside = { ...user, email: "kari@uio.no" };
		expect(buildActiveAccountFields(outside, details).google).toBe("not_applicable");
	});

	it("keeps the directory ids of a former account", () => {
		const previous = {
			googleUserId: "google1",
			slackUserId: "slack1",
		} as Doc<"memberAccounts">;
		expect(buildActiveAccountFields(user, { ...details, previous })).toMatchObject({
			googleUserId: "google1",
			slackUserId: "slack1",
		});
	});
});

describe("findContactEmail", () => {
	const email = "kari@uio.example";

	it.each([
		["active", "kari@ifinavet.no"],
		["onboarding", email],
		["offboarding", email],
		["offboarded", email],
		["cancelled", email],
	] as const)("of a member whose account is %s", async (stage, expected) => {
		const { t } = await setup();
		const { _id } = await insertUser(t, email);
		await insertAccount(t, _id, "kari@ifinavet.no", { stage });
		expect(await t.run((ctx) => findContactEmail(ctx, _id, email))).toBe(expected);
	});

	it("finds an account that is only linked by the UiO address", async () => {
		const { t } = await setup();
		const { _id } = await insertUser(t, email);
		await insertAccount(t, _id, "kari@ifinavet.no", { userId: undefined, uioEmail: email });
		expect(await t.run((ctx) => findContactEmail(ctx, _id, email))).toBe("kari@ifinavet.no");
	});

	it("is the user's own address without an account", async () => {
		const { t } = await setup();
		const { _id } = await insertUser(t, email);
		expect(await t.run((ctx) => findContactEmail(ctx, _id, email))).toBe(email);
	});
});

describe("isCurrentStage", () => {
	it.each([
		["onboarding", true],
		["active", true],
		["offboarding", true],
		["offboarded", false],
		["cancelled", false],
	] as const)("%s is current: %s", (stage, current) => {
		expect(isCurrentStage(stage)).toBe(current);
	});
});
