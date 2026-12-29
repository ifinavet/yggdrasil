import {
	buildJobListingOrderUrl,
	JOB_LISTING_ORDER_PATH,
} from "@workspace/shared/job-listing-orders";
import { describe, expect, it } from "vitest";

const HUGIN = "https://hugin.example.test";

describe("buildJobListingOrderUrl", () => {
	it("points to the Hugin order form", () => {
		expect(buildJobListingOrderUrl(HUGIN)).toBe(`${HUGIN}${JOB_LISTING_ORDER_PATH}`);
	});
});
