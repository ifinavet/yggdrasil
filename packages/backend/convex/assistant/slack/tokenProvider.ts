export const SLACK_ROUTE = "/assistant/slack";
export const PUBLIC_KEYS_ROUTE = `${SLACK_ROUTE}/jwks.json`;
export const TOKEN_ALGORITHM = "ES256";
export const TOKEN_AUDIENCE = "assistant-slack";

export const getTokenIssuer = () => `${process.env.CONVEX_SITE_URL}${SLACK_ROUTE}`;
