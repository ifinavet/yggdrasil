import {
	getTokenIssuer,
	PUBLIC_KEYS_ROUTE,
	TOKEN_ALGORITHM,
	TOKEN_AUDIENCE,
} from "./assistant/slack/tokenProvider";

const localConvex = /^http:\/\/(127\.0\.0\.1|localhost):3210$/.test(
	process.env.CONVEX_CLOUD_URL ?? "",
);

let domain;
try {
	domain = process.env.CLERK_FRONTEND_API_URL;
} catch (error) {
	// Convex throws for missing auth-config variables, even when checked for undefined.
	if (!localConvex) throw error;
}

export default {
	providers: [
		...(domain ? [{ domain, applicationID: "convex" }] : []),
		{
			type: "customJwt",
			applicationID: TOKEN_AUDIENCE,
			issuer: getTokenIssuer(),
			jwks: `${process.env.CONVEX_SITE_URL}${PUBLIC_KEYS_ROUTE}`,
			algorithm: TOKEN_ALGORITHM,
		},
	],
};
