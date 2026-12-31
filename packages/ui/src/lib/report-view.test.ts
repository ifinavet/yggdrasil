import { describe, expect, it } from "vitest";
import { CLOSED_VIEW, formatReportView, parseReportView } from "./report-view";

describe("parseReportView", () => {
	it.each([
		{ search: "?topic=comments", view: { topic: "comments", filterValues: {} } },
		{
			search: "?topic=comments&rating=high&yesNo=ja&extra=1",
			view: { topic: "comments", filterValues: { rating: "high", yesNo: "ja" } },
		},
		{ search: "?topic=toString", view: CLOSED_VIEW },
		{ search: "?rating=high", view: CLOSED_VIEW },
		{ search: "", view: CLOSED_VIEW },
	])("reads $search", ({ search, view }) => {
		expect(parseReportView(new URLSearchParams(search))).toEqual(view);
	});
});

describe("formatReportView", () => {
	it.each(["?topic=comments&rating=low&yesNo=nei", "?topic=ratings", ""])("restores %s", (search) => {
		expect(formatReportView(parseReportView(new URLSearchParams(search)))).toBe(search);
	});
});
