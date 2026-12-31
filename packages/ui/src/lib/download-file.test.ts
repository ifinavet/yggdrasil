// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { downloadFile } from "./download-file";

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

it("downloadFile", () => {
	vi.useFakeTimers();
	const blobs: Blob[] = [];
	URL.createObjectURL = vi.fn((blob: Blob) => {
		blobs.push(blob);
		return "blob:report";
	});
	URL.revokeObjectURL = vi.fn();
	const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockReturnValue();

	downloadFile("Grad,År\nBachelor,1", "rapport.csv", "text/csv");

	expect(click.mock.contexts).toEqual([
		expect.objectContaining({ href: "blob:report", download: "rapport.csv" }),
	]);
	expect(blobs.map(({ type, size }) => [type, size])).toEqual([["text/csv;charset=utf-8", 19]]);
	expect(document.querySelector("a")).toBeNull();
	expect(URL.revokeObjectURL).not.toHaveBeenCalled();
	vi.runAllTimers();
	expect(URL.revokeObjectURL).toHaveBeenCalledExactlyOnceWith("blob:report");
});
