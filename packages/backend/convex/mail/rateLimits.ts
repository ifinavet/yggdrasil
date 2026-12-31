import { HOUR, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import { MAX_RECIPIENTS } from "./message";

export const mailRateLimiter = new RateLimiter(components.rateLimiter, {
	mailRecipient: { kind: "token bucket", rate: 60, period: HOUR, capacity: MAX_RECIPIENTS },
});
