import { expect, it } from "vitest";
import { buildJobListingFormSchema } from "./job-listing-form-schema";

const latestDeadline = new Date("2027-03-30T20:00:00Z");
const values = {
	title: "Jobb",
	teaser: "Hei!",
	description: "Beskrivelse",
	deadline: latestDeadline,
	type: "Trainee",
	company: { name: "Navet", id: "company-id" },
	contacts: [{ name: "Navn" }],
	applicationUrl: "https://example.com",
};

it("accepts short public-order text and custom job types when editing", () => {
	expect(buildJobListingFormSchema(latestDeadline).safeParse(values).success).toBe(true);
});

it("accepts the largest teaser supported by the public order settings", () => {
	expect(
		buildJobListingFormSchema(latestDeadline).safeParse({ ...values, teaser: "a".repeat(500) })
			.success,
	).toBe(true);
	expect(
		buildJobListingFormSchema(latestDeadline).safeParse({ ...values, teaser: "a".repeat(501) })
			.success,
	).toBe(false);
});

it.each(["title", "teaser", "type"])("still requires %s", (field) => {
	expect(
		buildJobListingFormSchema(latestDeadline).safeParse({ ...values, [field]: "" }).success,
	).toBe(false);
});
