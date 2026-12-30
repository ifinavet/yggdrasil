// @vitest-environment jsdom
import { defaultFeedbackFields } from "@workspace/shared/feedback";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { type FunctionReference, getFunctionName } from "convex/server";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackForms } from "./feedback-forms";

vi.mock("convex/react", () => ({
	useMutation: vi.fn(),
	usePaginatedQuery: vi.fn(),
	useQuery: vi.fn(),
}));

const saveDraft = vi.fn();
const forms = [
	{ _id: "standard", name: "Standardskjema", isDefault: true, isHidden: false, hasDraft: true },
	{ _id: "workshop", name: "Kursskjema", isDefault: false, isHidden: false, hasDraft: true },
];
const queryResults = {
	"feedback/forms/queries:getDraft": { name: "Kursskjema", draftFields: defaultFeedbackFields },
	"feedback/forms/queries:getVersions": [],
};

describe("FeedbackForms", () => {
	let container: HTMLDivElement;
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		vi.useFakeTimers();
		vi.stubGlobal(
			"ResizeObserver",
			class {
				observe() {}
				unobserve() {}
				disconnect() {}
			},
		);
		saveDraft.mockReset().mockResolvedValue("workshop");
		vi.mocked(useMutation).mockReturnValue(saveDraft as never);
		vi.mocked(usePaginatedQuery).mockReturnValue({
			results: forms,
			status: "Exhausted",
			loadMore: vi.fn(),
		} as never);
		vi.mocked(useQuery).mockImplementation(
			((query: FunctionReference<"query">) =>
				queryResults[getFunctionName(query) as keyof typeof queryResults]) as never,
		);
		container = document.body.appendChild(document.createElement("div"));
		root = createRoot(container);
		act(() => root.render(<FeedbackForms intro={null} />));
	});

	afterEach(() => {
		act(() => root.unmount());
		container.remove();
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	function findButton(name: string) {
		const match = [...container.querySelectorAll("button")].find((element) =>
			(element.getAttribute("aria-label") ?? element.textContent)?.includes(name),
		);
		if (!match) throw new Error(`No button named ${name}`);
		return match;
	}
	const click = (name: string) => act(async () => findButton(name).click());
	const listQuestionLabels = () =>
		[
			...container.querySelectorAll("[data-question-card] button[aria-expanded] span:nth-child(2)"),
		].map(({ textContent }) => textContent);

	it("moves focus into the opened form and back to its row", async () => {
		await click("Kursskjema");
		expect(document.activeElement).toBe(findButton("Alle skjemaer"));

		await click("Alle skjemaer");
		expect(document.activeElement).toBe(findButton("Kursskjema"));
	});

	it("still saves an edit made right before going back to the list", async () => {
		await click("Kursskjema");
		const name = container.querySelector<HTMLInputElement>("[aria-label=Skjemanavn]");
		act(() => {
			Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
				name,
				"Nytt navn",
			);
			name?.dispatchEvent(new Event("input", { bubbles: true }));
		});
		await click("Alle skjemaer");
		await act(() => vi.advanceTimersByTimeAsync(1000));

		expect(saveDraft).toHaveBeenCalledWith(
			expect.objectContaining({ formId: "workshop", name: "Nytt navn" }),
		);
	});

	it("reorders questions with buttons and stops at the ends", async () => {
		const [first, second] = listQuestionLabels();
		await click(first as string);
		expect(findButton("Flytt opp").disabled).toBe(true);

		await click("Flytt ned");
		expect(listQuestionLabels().slice(0, 2)).toEqual([second, first]);
		expect(findButton("Flytt opp").disabled).toBe(false);

		await click(listQuestionLabels().at(-1) as string);
		expect(findButton("Flytt ned").disabled).toBe(true);
	});
});
