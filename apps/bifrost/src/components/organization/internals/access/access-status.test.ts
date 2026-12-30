import type { Id } from "@workspace/backend/convex/dataModel";
import { describe, expect, it } from "vitest";
import {
	type AccessAccount,
	type AccessDrift,
	formatDriftText,
	getAccountStatus,
	listMissingIntegrations,
	prefillFromDrift,
} from "./access-status";

function createAccount(overrides: Partial<AccessAccount>): AccessAccount {
	return {
		_id: "account1" as Id<"memberAccounts">,
		name: "Kari Nordmann",
		workspaceEmail: "kari.nordmann@ifinavet.no",
		uioEmail: "karinor@uio.no",
		stage: "onboarding",
		google: "pending",
		welcomeSent: false,
		slackLinked: false,
		lastError: undefined,
		googleConnectionBlocked: false,
		googleOwner: undefined,
		updatedAt: 0,
		...overrides,
	};
}

function createDrift(overrides: Partial<AccessDrift>): AccessDrift {
	return {
		_id: "drift1" as Id<"accessDrift">,
		kind: "google_without_member",
		email: "snik@ifinavet.no",
		name: undefined,
		...overrides,
	};
}

describe("getAccountStatus", () => {
	it("keeps global Google failures out of account error messages", () => {
		expect(getAccountStatus(createAccount({ googleConnectionBlocked: true }))).toEqual({
			tone: "waiting",
			text: "Venter på Google-tilkoblingen",
			actions: ["retry", "cancel"],
		});
	});
	it("shows the error with retry and cancel while onboarding", () => {
		expect(getAccountStatus(createAccount({ lastError: "Resend er nede." }))).toEqual({
			tone: "failed",
			text: "Resend er nede.",
			actions: ["retry", "cancel"],
		});
	});

	it("only offers retry for failures after onboarding", () => {
		expect(
			getAccountStatus(createAccount({ stage: "offboarding", lastError: "Slack er nede." }))
				.actions,
		).toEqual(["retry"]);
		expect(
			getAccountStatus(createAccount({ stage: "cancelled", lastError: "Google er nede." })).actions,
		).toEqual(["retry"]);
	});

	it("asks for confirmation instead of retry when the Google address is already taken", () => {
		expect(
			getAccountStatus(createAccount({ lastError: "Finnes allerede.", googleOwner: "Kari Hansen" }))
				.actions,
		).toEqual(["confirmGoogle", "cancel"]);
	});

	it("follows onboarding from account creation to the first sign-in", () => {
		expect(getAccountStatus(createAccount({}))).toMatchObject({
			tone: "working",
			text: "Oppretter konto",
		});
		expect(getAccountStatus(createAccount({ welcomeSent: true }))).toMatchObject({
			tone: "waiting",
			text: "Venter på første innlogging",
			actions: ["cancel"],
		});
	});

	it("asks for manual Slack deactivation once the rest is removed", () => {
		expect(getAccountStatus(createAccount({ stage: "offboarded", slackLinked: true }))).toEqual({
			tone: "todo",
			text: "Deaktiver Slack-kontoen i Slack-admin",
			actions: ["slackDeactivated"],
		});
	});

	it("shows work in progress without actions while removing", () => {
		expect(getAccountStatus(createAccount({ stage: "offboarding" }))).toEqual({
			tone: "working",
			text: "Fjerner tilgang",
			actions: [],
		});
		expect(getAccountStatus(createAccount({ stage: "active" }))).toMatchObject({ actions: [] });
	});
});

describe("formatDriftText", () => {
	it("describes each kind of drift", () => {
		expect(formatDriftText(createDrift({}))).toBe("Har Google-konto, men er ikke medlem.");
		expect(formatDriftText(createDrift({ kind: "member_google_suspended" }))).toBe(
			"Er intern, men Google-kontoen er suspendert.",
		);
		expect(formatDriftText(createDrift({ kind: "slack_without_member" }))).toBe(
			"Er i Slack, men er ikke medlem.",
		);
	});
});

describe("prefillFromDrift", () => {
	it("splits the name and puts the address in the matching field", () => {
		expect(prefillFromDrift(createDrift({ name: "Kari Anne Nordmann" }))).toEqual({
			firstName: "Kari",
			lastName: "Anne Nordmann",
			uioEmail: "",
			workspaceEmail: "snik@ifinavet.no",
		});
		expect(
			prefillFromDrift(createDrift({ kind: "slack_without_member", email: "karinor@uio.no" })),
		).toEqual({ firstName: "", lastName: "", uioEmail: "karinor@uio.no", workspaceEmail: "" });
	});

	it("offers nothing to add for members who are already internal", () => {
		expect(prefillFromDrift(createDrift({ kind: "member_google_suspended" }))).toBeNull();
	});
});

describe("listMissingIntegrations", () => {
	it("lists what is not connected", () => {
		expect(listMissingIntegrations({ google: true, slack: true, slackInvite: true })).toEqual([]);
		expect(listMissingIntegrations({ google: false, slack: false, slackInvite: false })).toEqual([
			"Google Workspace",
			"Slack",
			"Slack-invitasjonslenken",
		]);
	});
});
