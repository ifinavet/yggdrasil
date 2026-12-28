// @vitest-environment jsdom
import { browserOptInKeys } from "@workspace/shared/feature-flags";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Meeting } from "./meeting-overview";
import { type ArchivedMeeting, PastMeetings } from "./past-meetings";

const calls = vi.hoisted(() => ({ add: vi.fn(), success: vi.fn() }));

vi.mock("convex/react", () => ({ useMutation: () => calls.add }));
vi.mock("sonner", () => ({ toast: { success: calls.success } }));

const link = "https://docs.google.com/document/d/document-0000000000000001/edit";
const archived = (fields: object) => ({ _id: "a", docUrl: link, ...fields }) as ArchivedMeeting;

let container: HTMLDivElement;
let root: Root;

const render = (past: Meeting[], archive: ArchivedMeeting[]) =>
	act(() => root.render(<PastMeetings past={past} archive={archive} />));
const button = (label: string) =>
	[...document.querySelectorAll("button")].find(({ textContent }) => textContent === label);
const click = (label: string) => act(async () => button(label)?.click());
const paste = (text: string) =>
	act(() => {
		const { set } = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value") ?? {};
		const field = document.querySelector("textarea");
		set?.call(field, text);
		field?.dispatchEvent(new Event("input", { bubbles: true }));
	});

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	calls.add.mockReset().mockResolvedValue({ added: 1, updated: 0 });
	calls.success.mockReset();
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	localStorage.clear();
	vi.unstubAllGlobals();
});

describe("past meetings", () => {
	it("groups both kinds by semester, newest first", () => {
		render(
			[{ _id: "p", date: "2027-01-12", status: "cancelled" } as Meeting],
			[
				archived({ _id: "a1", date: "2026-05-20" }),
				archived({ _id: "a2", date: "2026-07-27", secretary: "Åse", name: "Hastemøte" }),
				archived({ _id: "a3", date: "2026-11-24" }),
			],
		);
		const groups = [...container.querySelectorAll("details")].map((group) => ({
			title: group.querySelector("summary")?.textContent,
			open: group.open,
			links: [...group.querySelectorAll("a")].map((node) => node.getAttribute("href")),
		}));
		expect(groups).toEqual([
			{ title: "Våren 20271", open: true, links: ["/meetings/p"] },
			{
				title: "Høsten 20262",
				open: false,
				links: ["/meetings/archive/a3", "/meetings/archive/a2"],
			},
			{ title: "Våren 20261", open: false, links: ["/meetings/archive/a1"] },
		]);
		expect(container.textContent).toContain("Mandag 27. juliReferent: ÅseHastemøte");
		expect(container.textContent).toContain("Avlyst");
		expect(button("Legg til tidligere møter")).toBeUndefined();
	});

	it("shows nothing without past meetings", () => {
		render([], []);
		expect(container.textContent).toBe("");
	});
});

describe("pasting meetings", () => {
	beforeEach(() => localStorage.setItem(browserOptInKeys.meetingImport, "true"));

	it("sends the rows and closes", async () => {
		render([], []);
		await click("Legg til tidligere møter");
		await paste(`24.11.2026\tÅse\tEline\t${link}`);
		await click("Legg til 1 møte");
		expect(calls.add).toHaveBeenCalledWith({
			meetings: [
				{
					date: "2026-11-24",
					secretary: "Åse",
					chair: "Eline",
					docId: "document-0000000000000001",
				},
			],
		});
		expect(calls.success).toHaveBeenCalledWith("1 møte er lagt til, og 0 er oppdatert.");
		expect(document.querySelector("textarea")).toBeNull();
	});

	it("stops at a row it cannot read", async () => {
		render([], []);
		await click("Legg til tidligere møter");
		await paste(`24.11.2026\t\t\t${link}\n99.11.2026\t\t\t${link}`);
		expect(document.body.textContent).toContain("Rad 2: Datoen må være som 24.11.2026.");
		expect(button("Legg til 1 møte")?.disabled).toBe(true);
	});
});
