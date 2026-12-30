// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSearchState } from "./use-search-state";

vi.mock("next/navigation", () => ({
	usePathname: () => "/finance",
	useSearchParams: () => new URLSearchParams(window.location.search),
}));

function renderSearchState() {
	let state!: ReturnType<typeof useSearchState>;
	function Harness() {
		state = useSearchState();
		return null;
	}
	renderToStaticMarkup(<Harness />);
	return state;
}

describe("useSearchState", () => {
	beforeEach(() => history.replaceState(null, "", "/finance?status=sent"));

	it("keeps the other parameters and drops empty ones", () => {
		const { get, buildHref } = renderSearchState();
		expect(get("status")).toBe("sent");
		expect(buildHref({ invoice: "a" })).toBe("/finance?status=sent&invoice=a");
		expect(buildHref({ status: null })).toBe("/finance");
		expect(buildHref({ status: "" })).toBe("/finance");
	});

	it("adds a step to the history only when pushing", () => {
		const { replace, push } = renderSearchState();
		const steps = history.length;
		replace({ status: "upcoming" });
		expect(window.location.search).toBe("?status=upcoming");
		expect(history.length).toBe(steps);
		push({ invoice: "a" });
		expect(window.location.search).toBe("?status=sent&invoice=a");
		expect(history.length).toBe(steps + 1);
	});
});
