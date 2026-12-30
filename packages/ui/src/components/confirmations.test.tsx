// @vitest-environment jsdom
import { Button } from "@workspace/ui/components/button";
import { ConfirmBox } from "@workspace/ui/components/confirm-box";
import { ConfirmButton } from "@workspace/ui/components/confirm-button";
import { TitledPopover } from "@workspace/ui/components/titled-popover";
import { act, type ReactElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const onConfirm = vi.fn();
const text = { title: "Slette samtalen?", description: "Den kan ikke hentes tilbake." };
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
	Element.prototype.scrollIntoView = vi.fn();
	onConfirm.mockReset();
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
});

const render = (element: ReactElement) => act(async () => root.render(element));
const findButton = (name: string) =>
	[...document.querySelectorAll("button")].find(({ textContent }) => textContent === name);
const click = (name: string) =>
	act(async () => {
		findButton(name)?.focus();
		findButton(name)?.click();
	});
const pressEscape = () =>
	act(async () => {
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
	});
const typeComment = (value: string) =>
	act(async () => {
		const field = document.querySelector("textarea");
		Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(
			field,
			value,
		);
		field?.dispatchEvent(new Event("input", { bubbles: true }));
	});

type FormOptions = Partial<Parameters<typeof ConfirmButton>[0]>;

function BoxExample({ options }: Readonly<{ options: FormOptions }>) {
	const [isOpen, setIsOpen] = useState(false);
	return (
		<>
			<Button onClick={() => setIsOpen(true)}>Åpne</Button>
			{isOpen && (
				<ConfirmBox
					{...text}
					confirmLabel="Slett"
					onConfirm={onConfirm}
					onClose={() => setIsOpen(false)}
					{...options}
				/>
			)}
		</>
	);
}

const buildButton = (options: FormOptions = {}) => (
	<ConfirmButton
		trigger={<Button>Åpne</Button>}
		{...text}
		confirmLabel="Slett"
		onConfirm={onConfirm}
		{...options}
	/>
);
const buildBox = (options: FormOptions = {}) => <BoxExample options={options} />;

describe.each([
	{ name: "ConfirmButton", build: buildButton },
	{ name: "ConfirmBox", build: buildBox },
])("$name", ({ build }) => {
	const isOpen = () => document.body.textContent?.includes(text.title);

	it("confirm: runs once and closes", async () => {
		await render(build());
		await click("Åpne");
		expect(isOpen()).toBe(true);
		expect(onConfirm).not.toHaveBeenCalled();
		await click("Slett");
		expect(onConfirm).toHaveBeenCalledOnce();
		expect(isOpen()).toBe(false);
	});

	it.each([
		{ name: "cancel", close: () => click("Avbryt") },
		{ name: "Escape", close: pressEscape },
	])("$name: closes without running", async ({ close }) => {
		await render(build());
		await click("Åpne");
		await close();
		expect(isOpen()).toBe(false);
		expect(onConfirm).not.toHaveBeenCalled();
		await vi.waitFor(() => expect(document.activeElement).toBe(findButton("Åpne")));
	});

	it("refused: stays open with the error", async () => {
		onConfirm.mockResolvedValue(false);
		await render(build({ error: "Fristen er ute." }));
		await click("Åpne");
		expect(document.body.textContent).not.toContain("Fristen er ute.");
		await click("Slett");
		expect(isOpen()).toBe(true);
		expect(document.body.textContent).toContain("Fristen er ute.");
	});

	it("pending: blocks a second run and stays open", async () => {
		let finish = () => {};
		onConfirm.mockReturnValue(
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
		);
		await render(build());
		await click("Åpne");
		await click("Slett");
		expect(findButton("Jobber …")?.disabled).toBe(true);
		await pressEscape();
		await click("Jobber …");
		expect(isOpen()).toBe(true);
		expect(onConfirm).toHaveBeenCalledOnce();
		await act(async () => finish());
		expect(isOpen()).toBe(false);
	});

	it("disabled: cannot be confirmed", async () => {
		await render(build({ disabled: true }));
		await click("Åpne");
		await click("Slett");
		expect(onConfirm).not.toHaveBeenCalled();
	});

	it("required comment: refused when empty, trimmed when sent", async () => {
		await render(build({ comment: { label: "Hvorfor?", requiredMessage: "Skriv hvorfor." } }));
		await click("Åpne");
		await click("Slett");
		expect(onConfirm).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain("Skriv hvorfor.");
		await typeComment("  Dobbel søknad ");
		await click("Slett");
		expect(onConfirm).toHaveBeenCalledExactlyOnceWith("Dobbel søknad");
	});

	it("outer form: is not submitted", async () => {
		const submit = vi.fn();
		await render(
			<section onSubmit={submit} aria-label="outer">
				{build()}
			</section>,
		);
		await click("Åpne");
		await click("Slett");
		expect(onConfirm).toHaveBeenCalledOnce();
		expect(submit).not.toHaveBeenCalled();
	});
});

describe("ConfirmBox focus", () => {
	it("failed save: stays inside, so Escape still closes", async () => {
		onConfirm.mockResolvedValue(false);
		await render(buildBox());
		await click("Åpne");
		await click("Slett");
		expect(document.querySelector("section")?.contains(document.activeElement)).toBe(true);
		await pressEscape();
		expect(document.body.textContent).not.toContain(text.title);
	});

	it("no field: focuses the box and not a button", async () => {
		await render(buildBox());
		await click("Åpne");
		expect(document.activeElement).toBe(document.querySelector("section"));
	});
});

describe("TitledPopover", () => {
	it("close button", async () => {
		await render(
			<TitledPopover trigger={<Button>Åpne</Button>} title="Nytt møte">
				Dato
			</TitledPopover>,
		);
		await click("Åpne");
		expect(document.querySelector("[role=dialog]")?.textContent).toContain("Dato");
		await act(async () => document.querySelector<HTMLElement>("[aria-label=Lukk]")?.click());
		expect(document.querySelector("[role=dialog]")).toBeNull();
	});
});
