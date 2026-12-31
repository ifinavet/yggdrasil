// @vitest-environment jsdom
import { DEGREE_TYPES, STUDY_PROGRAMS } from "@workspace/shared/constants";
import { getFunctionName } from "convex/server";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StudentProfilePrompt from "./student-profile-prompt";

const { mutate, toast, session } = vi.hoisted(() => ({
	mutate: vi.fn(),
	toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
	session: { pathname: "/", graduated: null as unknown, missing: null as unknown },
}));

vi.mock("convex/react", () => ({
	useMutation: () => mutate,
	useQuery: (query: Parameters<typeof getFunctionName>[0]) =>
		getFunctionName(query).endsWith("graduatedProfile") ? session.graduated : session.missing,
}));
vi.mock("@workspace/auth/convex", () => ({
	Authenticated: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("next/navigation", () => ({ usePathname: () => session.pathname }));
vi.mock("sonner", () => ({ toast }));

const profile = { studyProgram: STUDY_PROGRAMS[0], degree: DEGREE_TYPES[1], year: 1 };
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.clearAllMocks();
	mutate.mockReset().mockResolvedValue(null);
	Object.assign(session, { pathname: "/", graduated: null, missing: null });
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
});

const renderPrompt = () => act(async () => root.render(<StudentProfilePrompt />));
const findButton = (name: string) =>
	[...document.querySelectorAll("button")].find(({ textContent }) => textContent === name);
const click = (name: string) => act(async () => findButton(name)?.click());
const pressEscape = () =>
	act(async () => {
		document.activeElement?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
		);
	});
const isShown = () => container.querySelector("section")?.closest("[hidden]") === null;

describe("graduated student", () => {
	beforeEach(async () => {
		session.graduated = profile;
		await renderPrompt();
	});

	it("shows the question in the page without taking focus", () => {
		expect(container.querySelector("section")?.textContent).toContain("Hva studerer du nå?");
		expect(document.querySelector("[role=dialog]")).toBeNull();
		expect(document.activeElement).toBe(document.body);
	});

	it("save: confirms the suggested profile", async () => {
		await click("Lagre");
		expect(mutate).toHaveBeenCalledExactlyOnceWith(profile);
		expect(toast.success).toHaveBeenCalledOnce();
	});

	it("double click: saves once", async () => {
		let finish = () => {};
		mutate.mockReturnValue(
			new Promise<void>((resolve) => {
				finish = resolve;
			}),
		);
		await click("Lagre");
		await click("Lagre");
		expect(findButton("Lagre")?.disabled).toBe(true);
		await act(async () => finish());
		expect(mutate).toHaveBeenCalledOnce();
	});

	it("server error: keeps the question open", async () => {
		mutate.mockRejectedValue(new Error("offline"));
		await click("Lagre");
		expect(toast.error).toHaveBeenCalledOnce();
		expect(isShown()).toBe(true);
	});

	it.each([
		{ name: "Ikke nå", close: () => click("Ikke nå") },
		{
			name: "Escape",
			close: async () => {
				document.querySelector<HTMLElement>("[role=combobox]")?.focus();
				await pressEscape();
			},
		},
	])("$name: hides the question, and the toast opens it again", async ({ close }) => {
		await close();
		expect(isShown()).toBe(false);
		expect(mutate).not.toHaveBeenCalled();
		await act(async () => toast.mock.lastCall?.[1].action.onClick());
		expect(isShown()).toBe(true);
		expect(document.activeElement).toBe(document.querySelector("[role=combobox]"));
	});
});

describe("missing profile", () => {
	beforeEach(() => {
		session.missing = { externalId: "student" };
	});

	it("blocks the page until the profile is saved", async () => {
		await renderPrompt();
		expect(document.querySelector("[role=dialog]")?.textContent).toContain(
			"Fullfør studentprofilen din",
		);
		await pressEscape();
		expect(document.querySelector("[role=dialog]")).not.toBeNull();
		expect(findButton("Ikke nå")).toBeUndefined();
		await click("Lagre");
		expect(mutate).toHaveBeenCalledExactlyOnceWith({ ...profile, externalId: "student" });
	});

	it("sign up page: asks nothing", async () => {
		session.pathname = "/sign-up";
		await renderPrompt();
		expect(document.querySelector("[role=dialog]")).toBeNull();
	});
});
