import { describe, expect, it } from "vitest";
import { buildOrganizerMarker } from "./organizer-role";

describe("buildOrganizerMarker", () => {
	it("returns nothing when the user is not an organizer", () => {
		expect(buildOrganizerMarker(null, false)).toBeNull();
		expect(buildOrganizerMarker(undefined, true)).toBeNull();
	});

	it("uses the solid primary color for the lead organizer", () => {
		expect(buildOrganizerMarker("hovedansvarlig", false)).toEqual({
			label: "Du er ansvarlig",
			className: "bg-primary-text text-background",
		});
	});

	it("uses the light primary color for a co-organizer", () => {
		expect(buildOrganizerMarker("medhjelper", false)).toEqual({
			label: "Du er medansvarlig",
			className: "bg-primary-light text-primary dark:bg-series-external dark:text-black",
		});
	});

	it("speaks in past tense for finished events", () => {
		expect(buildOrganizerMarker("hovedansvarlig", true)?.label).toBe("Du var ansvarlig");
		expect(buildOrganizerMarker("medhjelper", true)?.label).toBe("Du var medansvarlig");
	});
});
