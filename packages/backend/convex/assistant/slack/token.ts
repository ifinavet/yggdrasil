import { importJWK, SignJWT } from "jose";
import { getTokenIssuer, TOKEN_ALGORITHM, TOKEN_AUDIENCE } from "./tokenProvider";

const TOKEN_LIFETIME = "10m";

type SigningKey = { kty: "EC"; crv: "P-256"; x: string; y: string; d: string };

function readSigningKey(): SigningKey | null {
	const key = process.env.ASSISTANT_SLACK_KEY;
	return key ? JSON.parse(key) : null;
}

export function getPublicKeys() {
	const key = readSigningKey();
	if (!key) return null;
	const { kty, crv, x, y } = key;
	return { keys: [{ kty, crv, x, y, kid: x, alg: TOKEN_ALGORITHM, use: "sig" }] };
}

export async function createUserToken(externalId: string) {
	const key = readSigningKey();
	if (!key) throw new Error("ASSISTANT_SLACK_KEY is not set");
	return await new SignJWT()
		.setProtectedHeader({ alg: TOKEN_ALGORITHM, typ: "JWT", kid: key.x })
		.setSubject(externalId)
		.setIssuer(getTokenIssuer())
		.setAudience(TOKEN_AUDIENCE)
		.setIssuedAt()
		.setExpirationTime(TOKEN_LIFETIME)
		.sign(await importJWK(key, TOKEN_ALGORITHM));
}
