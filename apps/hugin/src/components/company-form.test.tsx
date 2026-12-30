// @vitest-environment jsdom
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CompanyForm, ServerError, useCompanySubmit } from "./company-form";

let container: HTMLDivElement;
let root: Root;
const send = vi.fn<(value: string) => Promise<void>>();

function Harness() {
	const { serverError, onSubmit, clearServerError } = useCompanySubmit(send);
	return (
		<CompanyForm submit={() => onSubmit({ value: "answer" })}>
			<ServerError message={serverError} />
			<button type="submit">Send</button>
			<button type="button" onClick={clearServerError}>
				Clear
			</button>
		</CompanyForm>
	);
}

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	send.mockReset();
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
	act(() => root.render(<Harness />));
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

const click = (index: number) =>
	act(async () => container.querySelectorAll("button")[index]?.click());
const getAlertText = () => container.querySelector('[role="alert"]')?.textContent;

it("sends the answers without an error", async () => {
	send.mockResolvedValue();
	await click(0);
	expect(send).toHaveBeenCalledExactlyOnceWith("answer");
	expect(getAlertText()).toBeUndefined();
});

it("shows a failure until it is cleared", async () => {
	send.mockRejectedValue(new ConvexError("Datoen er tatt."));
	await click(0);
	expect(getAlertText()).toBe("Datoen er tatt.");
	await click(1);
	expect(getAlertText()).toBeUndefined();
});

it("clears an earlier failure on a new attempt", async () => {
	send.mockRejectedValueOnce(new ConvexError("Datoen er tatt.")).mockResolvedValueOnce();
	await click(0);
	await click(0);
	expect(getAlertText()).toBeUndefined();
});
