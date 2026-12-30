// @vitest-environment jsdom
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingList } from "./meeting-list";
import type { Meeting } from "./meeting-overview";

const calls = vi.hoisted(() => ({
	reschedule: vi.fn(),
	cancel: vi.fn(),
	setSecretary: vi.fn(),
	undo: vi.fn(),
	showUndoToast: vi.fn(),
}));

vi.mock("convex/react", () => ({
	useMutation: (reference: never) =>
		calls[getFunctionName(reference).split(":")[1] as keyof typeof calls],
}));
vi.mock("@workspace/ui/components/undo-toast", () => ({ showUndoToast: calls.showUndoToast }));

const plannedMeeting = {
	_id: "planned",
	date: "2027-01-26",
	time: "07:30",
	room: "Awk",
	status: "planned",
	noticeDate: "2027-01-19",
	suggestions: ["2027-01-19", "2027-01-27"],
} as unknown as Meeting;

let container: HTMLDivElement;
let root: Root;

const render = (...meetings: Meeting[]) =>
	act(() => root.render(<MeetingList title="Kommende møter" meetings={meetings} board={[]} />));
const findButton = (label: string) =>
	[...container.querySelectorAll("button")].find((node) => node.textContent === label);
const click = (label: string) => act(async () => findButton(label)?.click());

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	for (const call of Object.values(calls)) call.mockReset().mockResolvedValue(null);
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
});

describe("notice status", () => {
	it.each([
		[{ status: "planned" }, "Innkalling sendes 19. januar"],
		[{ status: "sent" }, "Innkalling sendt 19. januar"],
		[{ status: "cancelled" }, "Avlyst"],
		[{ status: "collides", collision: "påskeuken" }, "Kolliderer med påskeuken"],
		[{ status: "sent", collision: "påskeuken" }, "Kolliderer med påskeuken"],
		[{ status: "failed", error: "Google svarte 403." }, "Innkallingen feilet. Google svarte 403."],
	])("%o shows %s", (fields, text) => {
		render({ ...plannedMeeting, ...fields } as Meeting);
		expect(container.textContent).toContain(text);
	});

	it("links to the meeting and shows the referent", () => {
		render({ ...plannedMeeting, status: "held", secretary: "Åse" });
		expect(container.textContent).toContain("Referent:Åse");
		expect(container.querySelector("a")?.getAttribute("href")).toBe("/meetings/planned");
	});

	it.each(["cancelled", "held"] as const)("offers no move for a %s meeting", (status) => {
		render({ ...plannedMeeting, status });
		expect(findButton("Flytt")).toBeUndefined();
	});
});

describe("inline fields", () => {
	const findField = (label: string) =>
		container.querySelector<HTMLInputElement>(`input[aria-label="${label}, tirsdag 26. januar"]`);
	const type = (input: HTMLInputElement | null, value: string) =>
		act(() => {
			const { set } = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value") ?? {};
			input?.focus();
			set?.call(input, value);
			input?.dispatchEvent(new Event("input", { bubbles: true }));
		});
	const press = (input: HTMLInputElement | null, key: string) =>
		act(async () => input?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })));

	it.each([
		["Klokkeslett", "08:15", { time: "08:15", room: "Awk" }],
		["Rom", "Python", { time: "07:30", room: "Python" }],
	])("saves %s on Enter with undo", async (label, value, changes) => {
		render(plannedMeeting);
		await type(findField(label), value);
		await press(findField(label), "Enter");
		expect(calls.reschedule.mock.calls).toEqual([
			[{ meetingId: "planned", date: "2027-01-26", ...changes }],
		]);
		expect(calls.showUndoToast.mock.calls[0]?.[0]).toMatchObject({
			id: "planned",
			message: "Møtet er endret.",
		});
	});

	it("restores the value on Escape and saves nothing", async () => {
		render(plannedMeeting);
		await type(findField("Rom"), "Python");
		await press(findField("Rom"), "Escape");
		await act(async () => findField("Rom")?.blur());
		expect(findField("Rom")?.value).toBe("Awk");
		expect(calls.reschedule).not.toHaveBeenCalled();
	});

	it("shows why a value was refused and keeps it for correction", async () => {
		calls.reschedule.mockRejectedValue(new ConvexError("Skriv hvilket rom møtet er i."));
		render(plannedMeeting);
		await type(findField("Rom"), "");
		await press(findField("Rom"), "Enter");
		expect(container.querySelector('[role="alert"]')?.textContent).toBe(
			"Skriv hvilket rom møtet er i.",
		);
		expect(calls.showUndoToast).not.toHaveBeenCalled();
	});

	it.each(["cancelled", "held"] as const)("shows plain text for a %s meeting", (status) => {
		render({ ...plannedMeeting, status, secretary: "Åse" });
		expect(container.querySelector("input, [role=combobox]")).toBeNull();
		expect(container.textContent).toContain("Awk");
		expect(container.textContent).toContain("Referent:Åse");
	});
});

describe("move panel", () => {
	it("moves to a suggested day with the same time and room, and can be undone", async () => {
		render(plannedMeeting);
		await click("Flytt");
		await click("Ons 27. jan.");
		expect(calls.reschedule).toHaveBeenCalledWith({
			meetingId: "planned",
			date: "2027-01-27",
			time: "07:30",
			room: "Awk",
		});
		const [toast] = calls.showUndoToast.mock.calls[0] ?? [];
		expect(toast.message).toBe("Møtet er flyttet til onsdag 27. januar.");
		await toast.undo();
		expect(calls.undo).toHaveBeenCalledWith({ meetingId: "planned" });
		expect(findButton("Avlys møtet")).toBeUndefined();
	});

	it("shows why a move was refused and stays open", async () => {
		calls.reschedule.mockRejectedValue(new ConvexError("Datoen kolliderer med 17. mai."));
		render(plannedMeeting);
		await click("Flytt");
		await click("Tir 19. jan.");
		expect(container.querySelector('[role="alert"]')?.textContent).toBe(
			"Datoen kolliderer med 17. mai.",
		);
		expect(calls.showUndoToast).not.toHaveBeenCalled();
	});

	it("cancels with undo and warns that Slack gets a message when the notice is sent", async () => {
		render({ ...plannedMeeting, status: "sent" });
		await click("Flytt");
		expect(container.textContent).toContain("Navet Bot skriver endringen");
		await click("Avlys møtet");
		expect(calls.cancel).toHaveBeenCalledWith({ meetingId: "planned" });
		expect(calls.showUndoToast.mock.calls[0]?.[0].message).toBe("Møtet er avlyst.");
	});
});
