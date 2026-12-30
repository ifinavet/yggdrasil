const EMAIL_LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function readEmailLinkToken(fragment: string): string | null {
	const token = new URLSearchParams(fragment.replace(/^#/, "")).get("token");
	return token && EMAIL_LINK_TOKEN_PATTERN.test(token) ? token : null;
}
