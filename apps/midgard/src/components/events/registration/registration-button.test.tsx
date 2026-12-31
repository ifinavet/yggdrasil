// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublishedEvent } from "@/utils/published-event";
import RegistrationButton from "./registration-button";
import type { EventRegistrationSummary } from "./registration-summary";

const { mutate, capture, toast, session } = vi.hoisted(() => ({
	mutate: vi.fn(),
	capture: vi.fn(),
	toast: Object.assign(vi.fn(), { success: vi.fn(), warning: vi.fn(), error: vi.fn() }),
	session: { isAuthenticated: true, points: [] as { severity: number }[] },
}));

vi.mock("convex/react", () => ({
	useMutation: () => mutate,
	useQuery: () => session.points,
}));
vi.mock("@workspace/auth/convex", () => ({
	useConvexAuth: () => ({ isAuthenticated: session.isAuthenticated }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/events/event" }));
vi.mock("posthog-js/react", () => ({
	usePostHog: () => ({ capture, captureException: vi.fn() }),
}));
vi.mock("sonner", () => ({ toast }));

const event = { _id: "event", title: "Kodekveld", eventStart: 0 } as PublishedEvent;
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
	vi.clearAllMocks();
	mutate.mockReset().mockResolvedValue("registered");
	Object.assign(session, { isAuthenticated: true, points: [] });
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
const findInput = () => document.querySelector("input");
const typeNote = (note: string) =>
	act(async () => {
		const input = findInput();
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, note);
		input?.dispatchEvent(new Event("input", { bubbles: true }));
	});

type OwnRegistration = NonNullable<EventRegistrationSummary["ownRegistration"]>;

const buildRegistration = (fields: Partial<OwnRegistration> = {}) =>
	({ _id: "registration", status: "registered", note: "Nøtter", ...fields }) as OwnRegistration;

const renderRegistration = ({
	ownRegistration = null,
	availableSpots = 3,
	waitlistCount = 0,
	canUnregister = true,
	isEditingClosed = false,
}: Readonly<{
	ownRegistration?: OwnRegistration | null;
	availableSpots?: number;
	waitlistCount?: number;
	canUnregister?: boolean;
	isEditingClosed?: boolean;
}> = {}) =>
	render(
		<RegistrationButton
			registrationSummary={{ ownRegistration, waitlistCount } as EventRegistrationSummary}
			availableSpots={availableSpots}
			canUnregister={canUnregister}
			isEditingClosed={isEditingClosed}
			event={event}
		/>,
	);

const OPEN = "Meld deg på";
const SUBMIT = "Meld meg på!";
const WAITLIST_OPEN = "Det er fullt! Meld deg på venteliste";
const WAITLIST_SUBMIT = "Meld meg på ventelisten!";
const EDIT = "Rediger din påmelding";
const SAVE = "Lagre endringer";

describe("RegistrationButton access", () => {
	it("signed out: links to the sign in page", async () => {
		session.isAuthenticated = false;
		await renderRegistration();
		expect(container.querySelector("a")?.getAttribute("href")).toContain("/sign-in");
		expect(findButton(OPEN)).toBeUndefined();
	});

	it("too many points: links to the points", async () => {
		session.points = [{ severity: 3 }];
		await renderRegistration();
		expect(container.querySelector("a")?.getAttribute("href")).toBe("/profile#prikker");
		expect(findButton(OPEN)).toBeUndefined();
	});

	it("too many points: keeps editing open for a registered student", async () => {
		session.points = [{ severity: 3 }];
		await renderRegistration({ ownRegistration: buildRegistration() });
		expect(findButton(EDIT)).toBeDefined();
	});

	it("pending offer: links to the answer page", async () => {
		await renderRegistration({ ownRegistration: buildRegistration({ status: "pending" }) });
		expect(container.querySelector("a")?.getAttribute("href")).toBe(
			"/events/event/registration/registration",
		);
	});
});

describe("RegisterForm", () => {
	it("open: shows the form in the page with focus in the field", async () => {
		await renderRegistration();
		expect(findButton(OPEN)?.getAttribute("aria-expanded")).toBe("false");
		await click(OPEN);
		expect(findButton(OPEN)?.getAttribute("aria-expanded")).toBe("true");
		expect(container.contains(findInput())).toBe(true);
		expect(document.querySelector("[role=dialog]")).toBeNull();
		expect(document.activeElement).toBe(findInput());
		expect(capture).toHaveBeenCalledExactlyOnceWith("midgard-student_register_clicked", {
			eventId: "event",
			logged_in: true,
			waitlist: false,
		});
	});

	it("submit: sends the note and shows the calendar links", async () => {
		await renderRegistration();
		await click(OPEN);
		await typeNote("Alvorlig nøtteallergi");
		await click(SUBMIT);
		expect(mutate).toHaveBeenCalledExactlyOnceWith({
			note: "Alvorlig nøtteallergi",
			eventId: "event",
		});
		expect(toast.success).toHaveBeenCalledOnce();
		expect(findInput()).toBeNull();
		expect(container.querySelector("[role=status]")).toBeNull();
		expect(capture).toHaveBeenLastCalledWith("midgard-student_register", {
			eventId: "event",
			status: "registered",
		});
	});

	it("submit without a note", async () => {
		await renderRegistration();
		await click(OPEN);
		await click(SUBMIT);
		expect(mutate).toHaveBeenCalledExactlyOnceWith({ note: "", eventId: "event" });
	});

	it.each([
		{ name: "no spots", summary: { availableSpots: 0 } },
		{ name: "others waiting", summary: { waitlistCount: 1 } },
	])("$name: signs up for the waitlist", async ({ summary }) => {
		mutate.mockResolvedValue("waitlist");
		await renderRegistration(summary);
		await click(WAITLIST_OPEN);
		await click(WAITLIST_SUBMIT);
		expect(mutate).toHaveBeenCalledOnce();
		expect(toast.warning).toHaveBeenCalledWith(expect.stringMatching(/^Du står nå på ventelisten/));
	});

	it("last spot taken while the form is open: keeps the note and asks for the waitlist", async () => {
		mutate.mockResolvedValue("waitlist");
		await renderRegistration();
		await click(OPEN);
		await typeNote("Vegetar");
		await renderRegistration({ availableSpots: 0 });
		expect(findInput()?.value).toBe("Vegetar");
		await click(WAITLIST_SUBMIT);
		expect(mutate).toHaveBeenCalledExactlyOnceWith({ note: "Vegetar", eventId: "event" });
	});

	it("server error: stays open with the note, so the student can try again", async () => {
		mutate.mockRejectedValueOnce(new Error("full"));
		await renderRegistration();
		await click(OPEN);
		await typeNote("Vegetar");
		await click(SUBMIT);
		expect(toast.error).toHaveBeenCalledExactlyOnceWith("Oops! Noe gikk galt! Prøv igjen senere.");
		expect(findInput()?.value).toBe("Vegetar");
		await click(SUBMIT);
		expect(mutate).toHaveBeenCalledTimes(2);
		expect(findInput()).toBeNull();
	});

	it("double click: registers once", async () => {
		let finish = (_status: string) => {};
		mutate.mockReturnValue(
			new Promise<string>((resolve) => {
				finish = resolve;
			}),
		);
		await renderRegistration();
		await click(OPEN);
		const submit = findButton(SUBMIT);
		await act(async () => submit?.click());
		await act(async () => submit?.click());
		await click("Jobber …");
		await click(OPEN);
		await pressEscape();
		expect(findInput()).not.toBeNull();
		await act(async () => finish("registered"));
		expect(mutate).toHaveBeenCalledOnce();
		expect(findInput()).toBeNull();
	});

	it.each([
		{ name: "cancel", close: () => click("Avbryt") },
		{ name: "Escape", close: pressEscape },
		{ name: "same button", close: () => click(OPEN) },
	])("$name: closes, returns focus and keeps the note", async ({ close }) => {
		await renderRegistration();
		await click(OPEN);
		await typeNote("Vegetar");
		await close();
		expect(findInput()).toBeNull();
		expect(mutate).not.toHaveBeenCalled();
		expect(document.activeElement).toBe(findButton(OPEN));
		expect(container.querySelector("[role=status]")?.textContent).toContain(
			"Du er ikke påmeldt ennå",
		);
		await click(OPEN);
		expect(findInput()?.value).toBe("Vegetar");
	});

	it("closed without a note: shows no reminder", async () => {
		await renderRegistration();
		await click(OPEN);
		await click("Avbryt");
		expect(container.querySelector("[role=status]")).toBeNull();
	});

	it("registered: moves focus to the edit button", async () => {
		mutate.mockImplementation(async () => {
			await renderRegistration({ ownRegistration: buildRegistration() });
			return "registered";
		});
		await renderRegistration();
		await click(OPEN);
		await click(SUBMIT);
		expect(document.activeElement).toBe(findButton(EDIT));
	});
});

describe("EditRegistration", () => {
	it("save: sends the changed note and closes", async () => {
		await renderRegistration({ ownRegistration: buildRegistration() });
		await click(EDIT);
		expect(document.activeElement).toBe(findInput());
		expect(findInput()?.value).toBe("Nøtter");
		await typeNote("Nøtter og melk");
		await click(SAVE);
		expect(mutate).toHaveBeenCalledExactlyOnceWith({ id: "registration", note: "Nøtter og melk" });
		expect(findInput()).toBeNull();
		expect(document.activeElement).toBe(findButton(EDIT));
		expect(container.querySelector("[role=status]")).toBeNull();
	});

	it("Escape: keeps the unsaved change and says so", async () => {
		await renderRegistration({ ownRegistration: buildRegistration() });
		await click(EDIT);
		await typeNote("Nøtter og melk");
		await pressEscape();
		expect(mutate).not.toHaveBeenCalled();
		expect(container.querySelector("[role=status]")?.textContent).toContain("ikke lagret");
		await click(EDIT);
		expect(findInput()?.value).toBe("Nøtter og melk");
	});

	it("server error: stays open with the change", async () => {
		mutate.mockRejectedValue(new Error("offline"));
		await renderRegistration({ ownRegistration: buildRegistration() });
		await click(EDIT);
		await typeNote("Melk");
		await click(SAVE);
		expect(toast.error).toHaveBeenCalledOnce();
		expect(findInput()?.value).toBe("Melk");
	});

	it("editing closed", async () => {
		await renderRegistration({ ownRegistration: buildRegistration(), isEditingClosed: true });
		await click(EDIT);
		expect(findInput()).toBeNull();
	});

	it("unregister: asks first, and Escape in the question keeps the form open", async () => {
		await renderRegistration({ ownRegistration: buildRegistration() });
		await click(EDIT);
		await click("Meld meg av");
		expect(document.querySelector("[role=alertdialog]")).not.toBeNull();
		await pressEscape();
		expect(document.querySelector("[role=alertdialog]")).toBeNull();
		expect(findInput()).not.toBeNull();
		expect(mutate).not.toHaveBeenCalled();
	});

	it("unregistered: moves focus to the register button", async () => {
		await renderRegistration({ ownRegistration: buildRegistration() });
		await click(EDIT);
		await renderRegistration();
		expect(document.activeElement).toBe(findButton(OPEN));
	});
});
