import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Doc, Id } from "../_generated/dataModel";
import { activeAccountFields } from "./accounts";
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

describe("activeAccountFields", () => {
	it("describes a member who already has a workspace address", () => {
		expect(activeAccountFields(user, details)).toEqual({
			workspaceEmail: "kari@ifinavet.no",
			uioEmail: "kari@uio.no",
			firstName: "Kari",
			lastName: "Nordmann",
			groupId: "group1",
			stage: "active",
			google: "existing",
			userId: "user1",
			updatedAt: 1000,
		});
	});

	it("leaves Google out for an address outside the workspace", () => {
		const outside = { ...user, email: "kari@uio.no" };
		expect(activeAccountFields(outside, details).google).toBe("not_applicable");
	});

	it("keeps the directory ids of a former account", () => {
		const previous = {
			googleUserId: "google1",
			slackUserId: "slack1",
		} as Doc<"memberAccounts">;
		expect(activeAccountFields(user, { ...details, previous })).toMatchObject({
			googleUserId: "google1",
			slackUserId: "slack1",
		});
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
