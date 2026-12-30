import { describe, expect, it } from "vitest";
import { getLeadingRole } from "./helper";

describe("getLeadingRole", () => {
	it.each([
		[[], null],
		[["medhjelper"], "medhjelper"],
		[["hovedansvarlig"], "hovedansvarlig"],
		[["medhjelper", "hovedansvarlig"], "hovedansvarlig"],
	] as const)("resolves %j to %s", (roles, expected) => {
		expect(getLeadingRole(roles)).toBe(expected);
	});
});
