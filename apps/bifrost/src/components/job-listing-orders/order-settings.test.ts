import {
	JOB_LISTING_ORDER_DEFAULTS,
	jobListingOrderSettingsSchema,
} from "@workspace/shared/job-listing-orders";
import { describe, expect, it } from "vitest";

describe("jobListingOrderSettingsSchema", () => {
	it.each([
		["an empty title length", { titleMaxLength: undefined }, "Oppgi et helt tall."],
		["a title length with decimals", { titleMaxLength: 40.5 }, "Oppgi et helt tall."],
		["a long title", { titleMaxLength: 201 }, "Tittelen kan tillate høyst 200 tegn."],
		["a long teaser", { teaserMaxLength: 501 }, "Introen kan tillate høyst 500 tegn."],
		["a long job type", { jobTypes: ["a".repeat(41)] }, "En ansettelsesform kan ha høyst 40 tegn."],
	])("explains %s in Norwegian", (_name, change, message) => {
		const { error } = jobListingOrderSettingsSchema.safeParse({
			...JOB_LISTING_ORDER_DEFAULTS,
			...change,
		});
		expect(error?.issues.map((issue) => issue.message)).toEqual([message]);
	});
});
