import { act, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEmptyDraft } from "@/lib/company-application";
import { loadDraft } from "@/lib/company-application-storage";
import { useDraftAutosave } from "./use-draft-autosave";

let initialDescription: string | undefined;
let type: (description: string) => void = () => {};
let switchSemester: (semesterId: string, shouldSave: boolean) => void = () => {};

function Form({
	semesterId,
	onSwitch,
}: Readonly<{ semesterId: string; onSwitch: (id: string, save?: () => void) => void }>) {
	const [initial] = useState(
		() => loadDraft(semesterId) ?? { submissionId: `${semesterId}-id`, values: createEmptyDraft() },
	);
	const [values, setValues] = useState(initial.values);
	const sent = useRef(false);
	const flushDraft = useDraftAutosave(
		{ semesterId, submissionId: initial.submissionId, values },
		sent,
	);
	initialDescription = initial.values.description;
	type = (description) => setValues((current) => ({ ...current, description }));
	switchSemester = (id, shouldSave) => onSwitch(id, shouldSave ? flushDraft : undefined);
	return null;
}

function Picker() {
	const [semesterId, setSemesterId] = useState("spring");
	return (
		<Form
			key={semesterId}
			semesterId={semesterId}
			onSwitch={(id, save) => {
				save?.();
				setSemesterId(id);
			}}
		/>
	);
}

describe("useDraftAutosave", () => {
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		vi.useFakeTimers();
		const items = new Map<string, string>();
		vi.stubGlobal("localStorage", {
			getItem: (key: string) => items.get(key) ?? null,
			setItem: (key: string, value: string) => items.set(key, value),
			removeItem: (key: string) => items.delete(key),
		});
		root = createRoot(document.createElement("div"));
		act(() => root.render(<Picker />));
	});

	afterEach(() => {
		act(() => root.unmount());
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it("carries the latest answers to the next semester when saved before switching", () => {
		act(() => type("Skrevet rett før byttet"));
		act(() => switchSemester("autumn", true));

		expect(initialDescription).toBe("Skrevet rett før byttet");
	});

	it("would start the next semester from older answers without saving first", () => {
		act(() => type("Skrevet rett før byttet"));
		act(() => switchSemester("autumn", false));

		expect(initialDescription).not.toBe("Skrevet rett før byttet");
	});
});
