// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InvoicePanel } from "./invoice-panel";

vi.mock("convex/react", () => ({ useQuery: () => null, useMutation: () => vi.fn() }));

describe("InvoicePanel", () => {
	afterEach(() => {
		document.body.innerHTML = "";
		vi.unstubAllGlobals();
	});

	it("moves focus into the panel and back to what opened it", async () => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		document.body.innerHTML = "<button>Solvik AS</button><div></div>";
		const [opener, container] = [...document.body.children] as [HTMLButtonElement, HTMLElement];
		const root = createRoot(container);
		const show = (invoiceId: string | null) =>
			act(async () => root.render(<InvoicePanel invoiceId={invoiceId} onClose={vi.fn()} />));
		opener.focus();

		await show("invoice");
		expect(document.activeElement?.getAttribute("role")).toBe("dialog");
		await show(null);
		await vi.waitFor(() => expect(document.activeElement).toBe(opener));
		await act(async () => root.unmount());
	});
});
