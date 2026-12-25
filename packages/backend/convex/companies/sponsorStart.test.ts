import {
	SPONSOR_BASIS_MAX_LENGTH,
	sponsorStartSchema,
} from "@workspace/shared/organization/sponsor-start";
import { describe, expect, it } from "vitest";

const basis = "Avtale signert 12.08.2026";

describe("sponsorStartSchema", () => {
	it("trims the basis and keeps the date", () => {
		expect(sponsorStartSchema.parse({ startDate: "2026-08-12", basis: `  ${basis}\n` })).toEqual({
			startDate: "2026-08-12",
			basis,
		});
	});

	it.each([undefined, "", "     ", "ok", "a".repeat(SPONSOR_BASIS_MAX_LENGTH + 1)])(
		"rejects a date with the basis %j",
		(value) => {
			const result = sponsorStartSchema.safeParse({ startDate: "2026-08-12", basis: value });
			expect(result.error?.issues[0]?.message).toContain("Oppgi hva startdatoen bygger på");
		},
	);

	it.each(["", "2026-02-30", "12.08.2026"])("rejects the date %j", (startDate) => {
		expect(sponsorStartSchema.safeParse({ startDate, basis }).success).toBe(false);
	});
});
