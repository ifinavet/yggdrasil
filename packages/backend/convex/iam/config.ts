import { getEmailDomain, normalizeEmail } from "@workspace/shared/iam";
import { isLocalDevelopment } from "../auth/local";

export type GoogleConfig = Readonly<{
	serviceAccountEmail: string;
	privateKey: string;
	adminEmail: string;
	domain: string;
}>;

export type SlackConfig = Readonly<{ botToken: string }>;

export function readGoogleConfig(): GoogleConfig | null {
	const serviceAccountEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
	const privateKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
	const adminEmail = process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL;
	if (!serviceAccountEmail || !privateKey || !adminEmail) return null;
	return {
		serviceAccountEmail,
		privateKey: privateKey.replaceAll(String.raw`\n`, "\n"),
		adminEmail: normalizeEmail(adminEmail),
		domain: getEmailDomain(adminEmail),
	};
}

export function getWorkspaceDomain() {
	const adminEmail = process.env.GOOGLE_WORKSPACE_ADMIN_EMAIL;
	return adminEmail ? getEmailDomain(adminEmail) : null;
}

export function readSlackConfig(): SlackConfig | null {
	const botToken = process.env.SLACK_BOT_TOKEN;
	return botToken ? { botToken } : null;
}

export function readSlackInviteLink() {
	return process.env.SLACK_INVITE_LINK || undefined;
}

export function isWorkspaceEmail(email: string, domain: string | null) {
	return domain !== null && getEmailDomain(email) === domain;
}

function getFakeDirectoryUrl() {
	return isLocalDevelopment() ? process.env.IAM_FAKE_DIRECTORY_URL || null : null;
}

export function buildDirectoryUrl(url: string) {
	const fakeUrl = getFakeDirectoryUrl();
	if (!fakeUrl) return url;
	const { pathname, search } = new URL(url);
	return `${fakeUrl}${pathname}${search}`;
}

export function isFakeDirectory() {
	return getFakeDirectoryUrl() !== null;
}

export function isDirectoryDisabled() {
	return isLocalDevelopment() && !getFakeDirectoryUrl();
}
