// @vitest-environment jsdom
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu";
import {
	Sidebar,
	SidebarMenuButton,
	SidebarProvider,
	SidebarTrigger,
	useSidebar,
} from "@workspace/ui/components/sidebar";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PHONE_WIDTH = 390;
const DESKTOP_WIDTH = 1440;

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
	vi.stubGlobal("matchMedia", () => ({
		addEventListener: vi.fn(),
		removeEventListener: vi.fn(),
	}));
	Element.prototype.scrollIntoView = vi.fn();
	document.addEventListener("click", preventNavigation);
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	document.removeEventListener("click", preventNavigation);
	vi.unstubAllGlobals();
});

const preventNavigation = (event: Event) => event.preventDefault();

function SidebarState() {
	const { open, openMobile } = useSidebar();
	return <output>{`${open} ${openMobile}`}</output>;
}

function Example() {
	return (
		<SidebarProvider>
			<Sidebar>
				<a href="/">
					<img alt="Logo" />
				</a>
				<SidebarMenuButton asChild>
					<a href="/events">
						<span>Arrangementer</span>
					</a>
				</SidebarMenuButton>
				<SidebarMenuButton asChild>
					<a href="https://sentry.io" target="_blank" rel="noopener">
						Sentry
					</a>
				</SidebarMenuButton>
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<SidebarMenuButton>Bruker</SidebarMenuButton>
					</DropdownMenuTrigger>
					<DropdownMenuContent>
						<a href="/profile">
							<DropdownMenuItem>Konto</DropdownMenuItem>
						</a>
						<DropdownMenuItem>Tema</DropdownMenuItem>
					</DropdownMenuContent>
				</DropdownMenu>
			</Sidebar>
			<SidebarTrigger />
			<SidebarState />
		</SidebarProvider>
	);
}

async function renderSidebar(width: number) {
	vi.stubGlobal("innerWidth", width);
	await act(async () => root.render(<Example />));
}

const findTrigger = () => document.querySelector<HTMLElement>("[data-sidebar=trigger]");
const findElement = (text: string) =>
	[...document.querySelectorAll<HTMLElement>("a, button, span, [role=menuitem]")]
		.reverse()
		.find(({ textContent }) => textContent === text);
const click = (element: Element | null | undefined, init: MouseEventInit = {}) =>
	act(async () => {
		if (!element) throw new Error("Nothing to click");
		element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...init }));
	});
const openUserMenu = () =>
	act(async () => {
		findElement("Bruker")?.dispatchEvent(
			new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }),
		);
	});
const readState = () => document.querySelector("output")?.textContent;

describe("Sidebar on a phone", () => {
	beforeEach(async () => {
		await renderSidebar(PHONE_WIDTH);
		await click(findTrigger());
		expect(readState()).toBe("true true");
	});

	it("closes on a menu item", async () => {
		await click(findElement("Arrangementer"));
		expect(readState()).toBe("true false");
		expect(document.querySelector("[role=dialog]")).toBeNull();
	});

	it("closes on the logo", async () => {
		await click(document.querySelector("img"));
		expect(readState()).toBe("true false");
	});

	it("closes on a user menu link", async () => {
		await openUserMenu();
		await click(findElement("Konto"));
		expect(readState()).toBe("true false");
	});

	it("stays open for the user menu and its actions", async () => {
		await openUserMenu();
		expect(findElement("Tema")).toBeDefined();
		await click(findElement("Tema"));
		expect(readState()).toBe("true true");
	});

	it.each([
		["ctrl", { ctrlKey: true }],
		["cmd", { metaKey: true }],
		["shift", { shiftKey: true }],
	])("stays open for a %s click", async (_key, init) => {
		await click(findElement("Arrangementer"), init);
		expect(readState()).toBe("true true");
	});

	it("stays open for a new tab link", async () => {
		await click(findElement("Sentry"));
		expect(readState()).toBe("true true");
	});

	it("closes on browser back", async () => {
		await act(async () => window.dispatchEvent(new PopStateEvent("popstate")));
		expect(readState()).toBe("true false");
	});

	it("returns focus to the trigger", async () => {
		await click(findElement("Arrangementer"));
		await act(async () => new Promise((resolve) => setTimeout(resolve)));
		expect(document.activeElement).toBe(findTrigger());
	});
});

describe("Sidebar on a desktop", () => {
	it("stays open on a link and on browser back", async () => {
		await renderSidebar(DESKTOP_WIDTH);
		await click(findElement("Arrangementer"));
		await act(async () => window.dispatchEvent(new PopStateEvent("popstate")));
		expect(readState()).toBe("true false");
		expect(findElement("Arrangementer")).toBeDefined();
	});
});
