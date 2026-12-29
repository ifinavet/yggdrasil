import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useInsightParams } from "./use-insight-params";

const navigation = vi.hoisted(() => ({ search: "", replace: vi.fn() }));

vi.mock("next/navigation", () => ({
	usePathname: () => "/insight",
	useRouter: () => ({ replace: navigation.replace }),
	useSearchParams: () => new URLSearchParams(navigation.search),
}));

function renderInsightParams(search: string) {
	navigation.search = search;
	let params!: ReturnType<typeof useInsightParams>;
	function Harness() {
		params = useInsightParams();
		return null;
	}
	renderToStaticMarkup(<Harness />);
	return params;
}

describe("useInsightParams", () => {
	beforeEach(() => navigation.replace.mockClear());

	it.each([
		["", { tab: "studenter" }, "/insight?tab=studenter"],
		["tab=studenter&by=kull", { by: "uke" }, "/insight?tab=studenter&by=uke"],
		["tab=studenter&by=kull", { by: null }, "/insight?tab=studenter"],
		["tab=studenter", { tab: "", by: null }, "/insight"],
		[
			"",
			{ foodProduct: "Bedriftspresentasjon og mat" },
			"/insight?foodProduct=Bedriftspresentasjon+og+mat",
		],
	])("links and navigates from ?%s with %o to %s", (search, changes, href) => {
		const { buildHref: hrefWith, update } = renderInsightParams(search);

		expect(hrefWith(changes)).toBe(href);
		update(changes);
		expect(navigation.replace).toHaveBeenCalledExactlyOnceWith(href, { scroll: false });
	});
});
