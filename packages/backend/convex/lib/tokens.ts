import { getHuginOrigin } from "./origins";

const TOKEN_BYTES = 32;

export const LINK_TOKEN_LENGTH = Math.ceil((TOKEN_BYTES * 4) / 3);

export function generateLinkToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(TOKEN_BYTES));
	return btoa(String.fromCodePoint(...bytes))
		.replaceAll("+", "-")
		.replaceAll("/", "_")
		.replaceAll("=", "");
}

export function buildTokenUrl(path: string, token: string, query: Record<string, string> = {}) {
	const url = new URL(path, getHuginOrigin());
	url.search = new URLSearchParams(query).toString();
	url.hash = new URLSearchParams({ token }).toString();
	return url.toString();
}

export async function hashSha256(token: string): Promise<string> {
	const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
	return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export { hashSha256 as hashLinkToken };
