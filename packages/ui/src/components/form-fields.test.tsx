// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	DateField,
	type FormField,
	NumberField,
	SelectField,
	SwitchField,
	TextareaField,
	TextField,
} from "./form-fields";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

function show(node: ReactNode) {
	act(() => root.render(node));
}

function fakeField<Value>(value: Value, meta: Partial<FormField<Value>["state"]["meta"]> = {}) {
	return {
		name: "answer",
		state: { value, meta: { isTouched: false, isValid: true, errors: [], ...meta } },
		handleBlur: vi.fn(),
		handleChange: vi.fn(),
	};
}

function findLabeledControl() {
	const { htmlFor } = container.querySelector("label") as HTMLLabelElement;
	return document.getElementById(htmlFor) as HTMLInputElement;
}

function getDescriptionTexts(control: Element) {
	const ids = control.getAttribute("aria-describedby")?.split(" ") ?? [];
	return ids.map((id) => document.getElementById(id)?.textContent);
}

function type(control: HTMLInputElement, value: string) {
	act(() => {
		Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control), "value")?.set?.call(
			control,
			value,
		);
		control.dispatchEvent(new Event("input", { bubbles: true }));
	});
}

describe("labels", () => {
	it.each([
		["text", <TextField key="0" field={fakeField("a")} label="Svar" />],
		["textarea", <TextareaField key="1" field={fakeField("a")} label="Svar" />],
		["number", <NumberField key="2" field={fakeField(1)} label="Svar" />],
		["date", <DateField key="3" field={fakeField("2027-02-09")} label="Svar" />],
		["select", <SelectField key="4" field={fakeField("a")} label="Svar" options={["a", "b"]} />],
		["switch", <SwitchField key="5" field={fakeField(true)} label="Svar" />],
	])("%s", (_, node) => {
		show(node);
		expect(findLabeledControl()).not.toBeNull();
	});

	it("keeps two forms with the same field name apart", () => {
		show(
			<>
				<TextField field={fakeField("a")} label="Første" />
				<TextField field={fakeField("b")} label="Andre" />
			</>,
		);
		const ids = [...container.querySelectorAll("input")].map(({ id }) => id);
		expect(new Set(ids).size).toBe(2);
	});
});

describe("errors", () => {
	const invalid = { isValid: false, errors: ["Må fylles ut", { message: "For kort" }, undefined] };

	it("waits until the field is touched", () => {
		show(<TextField field={fakeField("", invalid)} label="Svar" />);
		expect(container.querySelector('[role="alert"]')).toBeNull();
		expect(findLabeledControl().getAttribute("aria-invalid")).toBe("false");
	});

	it("announces text and schema errors after the description", () => {
		show(
			<TextField
				field={fakeField("", { ...invalid, isTouched: true })}
				label="Svar"
				description="Kort svar"
			/>,
		);
		const control = findLabeledControl();
		expect(control.getAttribute("aria-invalid")).toBe("true");
		expect(getDescriptionTexts(control)).toEqual(["Kort svar", "Må fylles utFor kort"]);
	});
});

describe("values", () => {
	it("passes typed text and blur to the field", () => {
		const field = fakeField<string | undefined>(undefined);
		show(<TextField field={field} label="Svar" />);
		const control = findLabeledControl();
		expect(control.value).toBe("");
		type(control, "Hei");
		expect(field.handleChange).toHaveBeenCalledWith("Hei");
		act(() => control.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
		expect(field.handleBlur).toHaveBeenCalledOnce();
	});

	it.each([
		[7, "7", "12", 12],
		[Number.NaN, "", "0", 0],
		[3, "3", "", Number.NaN],
	])("number %s", (value, shown, typed, next) => {
		const field = fakeField(value);
		show(<NumberField field={field} label="Svar" />);
		const control = findLabeledControl();
		expect(control.value).toBe(shown);
		type(control, typed);
		expect(field.handleChange).toHaveBeenCalledWith(next);
	});

	it.each([
		["text", "b", ["a", "b"], "b"],
		["number", 2, [1, 2], "2"],
		["false", false, [true, false], "false"],
		["none", "", ["a"], "Velg"],
	])("select %s", (_, value, options, shown) => {
		show(<SelectField field={fakeField(value)} label="Svar" options={options} />);
		expect(findLabeledControl().textContent).toBe(shown);
	});
});
