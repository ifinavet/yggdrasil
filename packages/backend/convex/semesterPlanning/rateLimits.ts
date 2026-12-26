import { DAY, HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";

export const rateLimiter = new RateLimiter(components.rateLimiter, {
	brregSearch: { kind: "token bucket", rate: 120, period: MINUTE, capacity: 60 },
	submitApplication: { kind: "token bucket", rate: 5, period: HOUR, capacity: 5 },
	submitApplicationGlobal: { kind: "fixed window", rate: 200, period: HOUR },
	registerInterest: { kind: "token bucket", rate: 3, period: HOUR, capacity: 3 },
	registerInterestGlobal: { kind: "fixed window", rate: 20, period: DAY },
	resendApplicationConfirmation: { kind: "token bucket", rate: 3, period: HOUR, capacity: 3 },
});
