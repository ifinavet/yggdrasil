import { describe, expect, it } from "vitest";
import {
	APPROVE_BLOCKED_MESSAGE,
	buildCompanyChangeRows,
	findApprovalBlocker,
	formatBilling,
} from "./order-review";

describe("approveBlocker", () => {
	it("blocks approval while the company update is pending", () => {
		expect(findApprovalBlocker({ status: "pending" })).toBe(APPROVE_BLOCKED_MESSAGE);
	});

	it("allows approval without an update or after it is decided", () => {
		expect(findApprovalBlocker(null)).toBeUndefined();
		expect(findApprovalBlocker({ status: "approved" })).toBeUndefined();
		expect(findApprovalBlocker({ status: "rejected" })).toBeUndefined();
	});
});

describe("buildCompanyChangeRows", () => {
	it("lists only changed fields in a fixed order with the previous value", () => {
		const rows = buildCompanyChangeRows({
			changes: {
				description: "<p>Ny</p>",
				displayName: "Nytt navn",
			},
			previous: { displayName: "Gammelt navn" },
		});
		expect(rows).toEqual([
			{ key: "displayName", label: "Visningsnavn", before: "Gammelt navn", after: "Nytt navn" },
			{ key: "description", label: "Beskrivelse", before: undefined, after: "<p>Ny</p>" },
		]);
	});

	it("keeps a removed logo as a change", () => {
		const rows = buildCompanyChangeRows({
			changes: { logoUrl: null },
			previous: { logoUrl: "https://example.com/logo.png" },
		});
		expect(rows.map((row) => row.key)).toEqual(["logoUrl"]);
	});

	it("returns no rows when nothing changed", () => {
		expect(buildCompanyChangeRows({ changes: {}, previous: {} })).toEqual([]);
	});
});

describe("formatBilling", () => {
	it("joins the filled billing fields", () => {
		expect(formatBilling({ address: "Gate 1, 0150 Oslo", email: "f@b.no", reference: "" })).toBe(
			"Gate 1, 0150 Oslo, f@b.no",
		);
	});

	it("is empty without billing", () => {
		expect(formatBilling({ address: undefined, email: undefined, reference: undefined })).toBe("");
	});
});
