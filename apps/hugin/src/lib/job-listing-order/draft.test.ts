import { describe, expect, it } from "vitest";
import { buildDraftSnapshot, parseDraft } from "./draft";
import { createEmptyOrderForm } from "./form-values";

describe("order draft", () => {
	it("round-trips the form without the confirmation or honeypot", () => {
		const values = { ...createEmptyOrderForm(), note: "Hei", confirmAmount: true, website: "spam" };
		expect(parseDraft(JSON.parse(JSON.stringify(buildDraftSnapshot(values))))).toEqual({
			...values,
			confirmAmount: false,
			website: "",
		});
	});

	it("never stores the confirmation or honeypot", () => {
		const snapshot = buildDraftSnapshot({
			...createEmptyOrderForm(),
			confirmAmount: true,
			website: "spam",
		});
		expect(snapshot).toMatchObject({ confirmAmount: false, website: "" });
	});

	it("rejects missing and outdated drafts", () => {
		expect(parseDraft(null)).toBeNull();
		expect(parseDraft({ note: "Hei" })).toBeNull();
		expect(parseDraft({ ...createEmptyOrderForm(), listings: [] })).toBeNull();
	});
});
