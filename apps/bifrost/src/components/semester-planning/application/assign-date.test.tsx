// @vitest-environment jsdom
import type { Doc } from "@workspace/backend/convex/dataModel";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApplicationDetails, SemesterContext } from "./model";
import { StatusCard } from "./status-card";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock("convex/react", () => ({ useMutation: () => mutate }));

const dates = [
	{ _id: "feb-09", date: "2027-02-09" },
	{ _id: "feb-11", date: "2027-02-11", closedLabel: "Eksamen" },
	{ _id: "feb-16", date: "2027-02-16" },
] as Doc<"semesterDates">[];
const NEW_DATE = "Tirsdag 16. februar, ledig";
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	Element.prototype.scrollIntoView = vi.fn();
	mutate.mockReset().mockResolvedValue({ outsideAvailable: false });
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

const findButton = (name: string) =>
	[...document.querySelectorAll("button")].find(
		(button) => button.textContent === name || button.ariaLabel === name,
	);
const click = (name: string) =>
	act(async () => {
		const button =
			findButton(name) ?? document.querySelector<HTMLElement>(`[aria-label="${name}"]`);
		button?.focus();
		button?.click();
	});
const pressEscape = () =>
	act(async () => {
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
	});
const holdAssignment = () => {
	let resolveAssignment = (_result: { outsideAvailable: boolean }) => {};
	mutate.mockReturnValue(
		new Promise((resolve) => {
			resolveAssignment = resolve;
		}),
	);
	return () => act(async () => resolveAssignment({ outsideAvailable: false }));
};
const isPickerOpen = () => container.textContent?.includes("Velg dato for Solvik AS");
const renderCard = (companyByDate = new Map<string, string>(), assignedDate?: string) => {
	const details = {
		application: {
			_id: "application",
			_creationTime: 0,
			status: "applied",
			availableDates: ["2027-02-09"],
			assignedDate,
			contact: {},
		},
		offers: [],
		activity: [],
	} as unknown as ApplicationDetails;
	const context = {
		semester: { status: "open" },
		dates,
		companyByDate,
		memberNames: new Map(),
	} as unknown as SemesterContext;
	return act(async () =>
		root.render(<StatusCard details={details} context={context} companyName="Solvik AS" />),
	);
};

describe("AssignDateBox", () => {
	it("open: shows the calendar in the card with focus in the box", async () => {
		await renderCard();
		expect(isPickerOpen()).toBe(false);
		await click("Velg dato");
		expect(isPickerOpen()).toBe(true);
		expect(document.querySelector("[role=dialog]")).toBeNull();
		expect(document.activeElement).toBe(container.querySelector("section"));
	});

	it("pick: assigns the date and returns focus", async () => {
		await renderCard();
		await click("Velg dato");
		await click(NEW_DATE);
		expect(container.querySelector("[role=alert]")?.textContent).toContain("ikke krysset av");
		await click("Velg tir 16. feb");
		expect(mutate).toHaveBeenCalledExactlyOnceWith({
			applicationId: "application",
			date: "2027-02-16",
		});
		expect(isPickerOpen()).toBe(false);
		expect(document.activeElement).toBe(findButton("Velg dato"));
	});

	it("opener gone after pick: focuses the next action", async () => {
		const finishAssignment = holdAssignment();
		await renderCard();
		await click("Velg dato");
		await click(NEW_DATE);
		await click("Velg tir 16. feb");
		await renderCard(undefined, "2027-02-16");
		expect(findButton("Velg dato")).toBeUndefined();
		await finishAssignment();
		expect(isPickerOpen()).toBe(false);
		expect(document.activeElement).toBe(findButton("Lag tilbud"));
	});

	it("other answer while pending: stays open when the date is saved", async () => {
		const finishAssignment = holdAssignment();
		await renderCard();
		await click("Velg dato");
		await click(NEW_DATE);
		await click("Velg tir 16. feb");
		await click("Avslå");
		await finishAssignment();
		expect(container.textContent).toContain("Avslå søknaden fra Solvik AS?");
	});

	it("server error: keeps the picked date", async () => {
		mutate.mockRejectedValue(new Error("offline"));
		await renderCard();
		await click("Velg dato");
		await click(NEW_DATE);
		await click("Velg tir 16. feb");
		expect(findButton("Velg tir 16. feb")).toBeDefined();
	});

	it("date taken while picked: cannot be assigned", async () => {
		await renderCard();
		await click("Velg dato");
		await click(NEW_DATE);
		await renderCard(new Map([["2027-02-16", "Fjordkraft AS"]]));
		expect(findButton("Velg tir 16. feb")?.disabled).toBe(true);
		await click("Velg tir 16. feb");
		expect(mutate).not.toHaveBeenCalled();
	});

	it.each([
		{ name: "cancel", close: () => click("Avbryt") },
		{ name: "Escape", close: pressEscape },
	])("$name: closes without assigning and returns focus", async ({ close }) => {
		await renderCard();
		await click("Velg dato");
		await click(NEW_DATE);
		await close();
		expect(isPickerOpen()).toBe(false);
		expect(mutate).not.toHaveBeenCalled();
		expect(document.activeElement).toBe(findButton("Velg dato"));
	});

	it("other answer: replaces the calendar", async () => {
		await renderCard();
		await click("Velg dato");
		await click("Avslå");
		expect(isPickerOpen()).toBe(false);
		expect(container.textContent).toContain("Avslå søknaden fra Solvik AS?");
	});
});
