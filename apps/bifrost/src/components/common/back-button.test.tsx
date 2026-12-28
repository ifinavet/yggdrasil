// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BackButton } from "./back-button";

const router = vi.hoisted(() => ({ back: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.clearAllMocks();
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
	act(() => root.render(<BackButton />));
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.restoreAllMocks();
});

it.each([
	{ name: "previous page", length: 2, back: 1, home: 0 },
	{ name: "front page in a new tab", length: 1, back: 0, home: 1 },
])("opens the $name", ({ length, back, home }) => {
	vi.spyOn(window.history, "length", "get").mockReturnValue(length);
	act(() => container.querySelector("button")?.click());
	expect(router.back).toHaveBeenCalledTimes(back);
	expect(router.push).toHaveBeenCalledTimes(home);
	if (home) expect(router.push).toHaveBeenCalledWith("/");
});
