import { describe, expect, it } from "vitest";
import { registrationClosedLabel } from "./registration-closed";

const event = { published: true, externalEvent: false };

describe("registrationClosedLabel", () => {
	it.each([undefined, "registered", "pending", "waitlist"] as const)(
		"closes nothing before the start for someone whose status is %s",
		(status) => {
			expect(registrationClosedLabel(event, status, false)).toBeNull();
		},
	);

	it.each([undefined, "pending", "waitlist"] as const)(
		"closes registration after the start for someone whose status is %s",
		(status) => {
			expect(registrationClosedLabel(event, status, true)).toBe("Påmeldingen er stengt");
		},
	);

	it("still lets a registered student open their registration after the start", () => {
		expect(registrationClosedLabel(event, "registered", true)).toBeNull();
	});

	it("offers no registration for a draft or an external event without a link", () => {
		expect(registrationClosedLabel({ ...event, published: false }, undefined, false)).toBe(
			"Arrangementet er ikke publisert",
		);
		expect(registrationClosedLabel({ ...event, externalEvent: true }, undefined, false)).toBe(
			"Påmeldingen skjer utenfor Navet",
		);
	});
});
