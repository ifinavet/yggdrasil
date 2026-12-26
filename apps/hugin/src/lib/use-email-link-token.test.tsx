import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, it } from "vitest";
import { useEmailLinkToken } from "./use-email-link-token";

const FIRST = "a".repeat(43);
const SECOND = "b".repeat(43);

function Token() {
	return String(useEmailLinkToken());
}

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	window.location.hash = `#token=${FIRST}`;
});

it("has no token yet on the server", () => {
	expect(renderToString(<Token />)).toBe("undefined");
});

it("follows the fragment in the browser", () => {
	const container = document.createElement("div");
	const root = createRoot(container);
	act(() => root.render(<Token />));
	expect(container.textContent).toBe(FIRST);

	act(() => {
		window.location.hash = `#token=${SECOND}`;
		window.dispatchEvent(new HashChangeEvent("hashchange"));
	});
	expect(container.textContent).toBe(SECOND);

	act(() => {
		window.location.hash = "";
		window.dispatchEvent(new HashChangeEvent("hashchange"));
	});
	expect(container.textContent).toBe("null");
	act(() => root.unmount());
});
