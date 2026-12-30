// @vitest-environment jsdom
import type { Id } from "@workspace/backend/convex/dataModel";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContactNameInput } from "./contact-name-input";

const KARI = { _id: "kari", name: "Kari Berg", email: "kari@example.test", phone: "40000000" };
const OLA = { _id: "ola", name: "Ola", phone: "41111111" };
const useQuery = vi.hoisted(() => vi.fn());
vi.mock("convex/react", () => ({ useQuery }));

const onPick = vi.fn();
const onKeyDown = vi.fn();

function Form({ companyId }: Readonly<{ companyId?: string }>) {
	const [name, setName] = useState("");
	return (
		<ContactNameInput
			label="Navn"
			companyId={companyId as Id<"companies"> | undefined}
			value={name}
			onChange={setName}
			onKeyDown={onKeyDown}
			onPick={onPick}
		/>
	);
}

describe("ContactNameInput", () => {
	let cleanUp: () => void;

	const render = (companyId?: string) => {
		const container = document.body.appendChild(document.createElement("div"));
		const root = createRoot(container);
		cleanUp = () => {
			act(() => root.unmount());
			container.remove();
		};
		act(() => root.render(<Form companyId={companyId} />));
		const input = container.querySelector("input") as HTMLInputElement;
		act(() => input.focus());
		return input;
	};
	const type = (input: HTMLInputElement, value: string) =>
		act(() => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
			input.dispatchEvent(new Event("input", { bubbles: true }));
		});
	const press = (input: HTMLInputElement, key: string) =>
		act(() => {
			input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
		});
	const listOptionLabels = () =>
		[...document.querySelectorAll("[cmdk-item]")].map(({ textContent }) => textContent);

	beforeEach(() => {
		vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				unobserve() {}
				disconnect() {}
			},
		);
		Element.prototype.scrollIntoView = () => {};
		useQuery.mockReturnValue([KARI, OLA]);
	});
	afterEach(() => {
		cleanUp();
		vi.clearAllMocks();
		vi.unstubAllGlobals();
	});

	it("shows the contacts on focus and narrows them while typing", () => {
		const input = render("company");
		expect(listOptionLabels()).toEqual(["Kari Bergkari@example.test", "Ola41111111"]);
		type(input, "berg");
		expect(listOptionLabels()).toEqual(["Kari Bergkari@example.test"]);
		type(input, "Kari Berger");
		expect(listOptionLabels()).toEqual([]);
		expect(onPick).not.toHaveBeenCalled();
	});

	it("picks with the arrow keys and Enter", () => {
		const input = render("company");
		press(input, "ArrowDown");
		press(input, "Enter");
		expect(onPick).toHaveBeenCalledExactlyOnceWith(OLA);
		expect(listOptionLabels()).toEqual([]);
		expect(onKeyDown).not.toHaveBeenCalled();
	});

	it("keeps a typed name on Enter", () => {
		const input = render("company");
		type(input, "Kari");
		press(input, "Enter");
		expect(onPick).not.toHaveBeenCalled();
		expect(onKeyDown).toHaveBeenCalledOnce();
		expect(input.value).toBe("Kari");
	});

	it("asks for nothing before a company is chosen", () => {
		useQuery.mockReturnValue(undefined);
		render();
		expect(useQuery).toHaveBeenLastCalledWith(expect.anything(), "skip");
		expect(listOptionLabels()).toEqual([]);
	});
});
