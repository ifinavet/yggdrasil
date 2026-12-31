import type { api } from "@workspace/backend/convex/api";
import { isUioEmail } from "@workspace/shared/iam";
import type { FunctionReturnType } from "convex/server";

export type AccessOverview = FunctionReturnType<typeof api.iam.queries.overview>;
export type AccessAccount = AccessOverview["accounts"][number];
export type AccessDrift = AccessOverview["drift"][number];

export type AccessAction = "retry" | "confirmGoogle" | "cancel" | "slackDeactivated";
export type AccessTone = "working" | "waiting" | "failed" | "todo";

export type AccessStatus = Readonly<{
	tone: AccessTone;
	text: string;
	actions: readonly AccessAction[];
}>;

export function getAccountStatus(account: AccessAccount): AccessStatus {
	const canCancel = account.stage === "onboarding";
	if (account.googleConnectionBlocked) {
		return {
			tone: "waiting",
			text: "Venter på Google-tilkoblingen",
			actions: canCancel ? ["retry", "cancel"] : ["retry"],
		};
	}
	if (account.lastError) {
		const next: AccessAction = account.googleOwner === undefined ? "retry" : "confirmGoogle";
		return {
			tone: "failed",
			text: account.lastError,
			actions: canCancel ? [next, "cancel"] : [next],
		};
	}
	switch (account.stage) {
		case "onboarding":
			return account.welcomeSent
				? { tone: "waiting", text: "Venter på første innlogging", actions: ["cancel"] }
				: { tone: "working", text: "Oppretter konto", actions: ["cancel"] };
		case "offboarding":
		case "cancelled":
			return { tone: "working", text: "Fjerner tilgang", actions: [] };
		case "offboarded":
			return {
				tone: "todo",
				text: "Deaktiver Slack-kontoen i Slack-admin",
				actions: ["slackDeactivated"],
			};
		default:
			return { tone: "working", text: "Sender velkomstmelding", actions: [] };
	}
}

export function formatDriftText(drift: AccessDrift) {
	switch (drift.kind) {
		case "google_without_member":
			return "Har Google-konto, men er ikke medlem.";
		case "member_google_suspended":
			return "Er intern, men Google-kontoen er suspendert.";
		case "slack_without_member":
			return "Er i Slack, men er ikke medlem.";
	}
}

export type OnboardingPrefill = Readonly<{
	firstName: string;
	lastName: string;
	uioEmail: string;
	workspaceEmail: string;
	group?: string;
}>;

export function prefillFromDrift(drift: AccessDrift): OnboardingPrefill | null {
	if (drift.kind === "member_google_suspended") return null;
	const [firstName = "", ...lastNameParts] = (drift.name ?? "").trim().split(/\s+/);
	const uio = isUioEmail(drift.email);
	return {
		firstName,
		lastName: lastNameParts.join(" "),
		uioEmail: uio ? drift.email : "",
		workspaceEmail: uio ? "" : drift.email,
	};
}

export function listMissingIntegrations(
	overview: Pick<AccessOverview, "google" | "slack" | "slackInvite">,
) {
	return [
		...(overview.google ? [] : ["Google Workspace"]),
		...(overview.slack ? [] : ["Slack"]),
		...(overview.slackInvite ? [] : ["Slack-invitasjonslenken"]),
	];
}
