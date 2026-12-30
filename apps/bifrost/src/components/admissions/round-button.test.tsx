// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RoundButton } from "./round-button";

const submit = vi.fn();
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	submit.mockReset().mockResolvedValue(true);
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
});

const click = (name: string) =>
	act(async () =>
		[...document.querySelectorAll("button")]
			.find(({ textContent }) => textContent === name)
			?.click(),
	);
const render = (hasHiddenCandidates: boolean) =>
	act(async () =>
		root.render(
			<RoundButton
				direction="next"
				disabled={false}
				hasHiddenCandidates={hasHiddenCandidates}
				error=""
				buildReview={() => ({ description: "3 kandidater får avslag.", submit })}
			/>,
		),
	);

describe("RoundButton", () => {
	it("all candidates visible: changes round at once", async () => {
		await render(false);
		await click("Neste runde");
		expect(submit).toHaveBeenCalledOnce();
	});

	it("hidden candidates: asks first", async () => {
		await render(true);
		await click("Neste runde");
		expect(submit).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain("3 kandidater får avslag.");
		await click("Gå videre");
		expect(submit).toHaveBeenCalledOnce();
	});
});
