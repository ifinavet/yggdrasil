import { describe, expect, it } from "vitest";
import { buildEventFormSchema } from "./event-form-schema";

const values = {
	title: "Tittel",
	teaser: "En teaser",
	eventDate: new Date(),
	registrationDate: new Date(),
	description: "En beskrivelse",
	foodItem: "food-item-id",
	location: "Ole-Johan Dahls hus",
	ageRestrictions: "Ingen",
	language: "norsk",
	participantsLimit: 10,
	hostingCompany: { name: "Bedrift", id: "company-id" },
	organizers: [{ userId: "user-id" as never, role: "hovedansvarlig" as never }],
	externalEvent: false,
};

describe("buildEventFormSchema", () => {
	it("requires a product when productRequired is true and none is chosen", () => {
		const result = buildEventFormSchema(true).safeParse(values);
		expect(result.success).toBe(false);
		expect(result.error?.issues).toContainEqual(
			expect.objectContaining({ path: ["productId"], message: "Velg et produkt" }),
		);
	});

	it("passes when productRequired is true and a product is chosen", () => {
		const result = buildEventFormSchema(true).safeParse({ ...values, productId: "product-id" });
		expect(result.success).toBe(true);
	});

	it("requires a food item", () => {
		const result = buildEventFormSchema(false).safeParse({ ...values, foodItem: undefined });
		expect(result.success).toBe(false);
		expect(result.error?.issues).toContainEqual(
			expect.objectContaining({ path: ["foodItem"], message: "Skulle vi hatt noe mat kanskje?" }),
		);
	});

	it("passes without a product when productRequired is false", () => {
		const result = buildEventFormSchema(false).safeParse(values);
		expect(result.success).toBe(true);
	});
});
