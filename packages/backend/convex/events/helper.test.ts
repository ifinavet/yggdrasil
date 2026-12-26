import { describe, expect, it } from "vitest";
import { leadingRole } from "./helper";

describe("leadingRole", () => {
	it.each([
		[[], null],
		[["medhjelper"], "medhjelper"],
		[["hovedansvarlig"], "hovedansvarlig"],
		[["medhjelper", "hovedansvarlig"], "hovedansvarlig"],
	] as const)("resolves %j to %s", (roles, expected) => {
		expect(leadingRole(roles)).toBe(expected);
	});
});
