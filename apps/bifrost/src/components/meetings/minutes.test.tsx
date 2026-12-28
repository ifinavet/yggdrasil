// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Minutes } from "./minutes";

const read = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({ useAction: () => read }));

const docUrl = "https://docs.google.com/document/d/document-0000000000000001/edit";

let container: HTMLDivElement;
let root: Root;

const render = (url?: string) =>
	act(async () => root.render(<Minutes id="a" docUrl={url} status="held" />));

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	read.mockReset();
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	Reflect.deleteProperty(navigator, "userAgentData");
	vi.unstubAllGlobals();
});

describe("minutes", () => {
	it("embeds the document in Chromium", async () => {
		Object.defineProperty(navigator, "userAgentData", { value: {}, configurable: true });
		await render(docUrl);
		expect(container.querySelector("iframe")?.getAttribute("src")).toBe(docUrl);
		expect(read).not.toHaveBeenCalled();
	});

	it("shows the text elsewhere", async () => {
		read.mockResolvedValue(
			"**Dato:** 24.11  \n**Referent:** Åse\n\n- Sak\n  - Vedtak\n\n<script>x</script>",
		);
		await render(docUrl);
		expect(read).toHaveBeenCalledWith({ id: "a" });
		expect(container.querySelector("iframe, script")).toBeNull();
		expect(container.querySelector("strong")?.textContent).toBe("Dato:");
		expect(container.querySelector("li li")?.textContent).toBe("Vedtak");
	});

	it("points to Google Docs when the text cannot be read", async () => {
		read.mockRejectedValue(new Error("403"));
		await render(docUrl);
		expect(container.textContent).toBe("Dokumentet kan ikke vises her. Åpne det i Google Docs.");
	});

	it("reads nothing without a document", async () => {
		await render();
		expect(container.textContent).toBe("Møtet har ikke noe dokument.");
		expect(read).not.toHaveBeenCalled();
	});
});
