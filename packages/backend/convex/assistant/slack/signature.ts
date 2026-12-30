import { MINUTE_MS } from "@workspace/shared/time";

const MAX_REQUEST_AGE_MS = 5 * MINUTE_MS;
const SIGNATURE = /^v0=([\da-f]{64})$/;

const parseHex = (hex: string) =>
	Uint8Array.from(hex.match(/../g) ?? [], (byte) => Number.parseInt(byte, 16));

export async function hasSlackSignature(headers: Headers, body: string) {
	const secret = process.env.SLACK_SIGNING_SECRET;
	const timestamp = headers.get("x-slack-request-timestamp");
	const signature = SIGNATURE.exec(headers.get("x-slack-signature") ?? "")?.[1];
	if (!secret || !timestamp || !signature) return false;
	const age = Math.abs(Date.now() - Number(timestamp) * 1000);
	if (Number.isNaN(age) || age > MAX_REQUEST_AGE_MS) return false;
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		"raw",
		encoder.encode(secret),
		{ name: "HMAC", hash: "SHA-256" },
		false,
		["verify"],
	);
	return await crypto.subtle.verify(
		"HMAC",
		key,
		parseHex(signature),
		encoder.encode(`v0:${timestamp}:${body}`),
	);
}
