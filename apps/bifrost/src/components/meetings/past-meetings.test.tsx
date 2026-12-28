// @vitest-environment jsdom
import { browserOptInKeys } from "@workspace/shared/feature-flags";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArchivedMeeting } from "./history";
import type { Meeting } from "./meeting-overview";
import { PastMeetings } from "./past-meetings";

const calls = vi.hoisted(() => ({ add: vi.fn(), success: vi.fn() }));

vi.mock("convex/react", () => ({ useMutation: () => calls.add }));
vi.mock("next/navigation", () => ({
	useSearchParams: () => new URLSearchParams(location.search),
	usePathname: () => "/meetings",
}));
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
const type = (field: HTMLInputElement | HTMLTextAreaElement | null, text: string) =>
	act(() => {
		if (!field) return;
		const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value") ?? {};
		set?.call(field, text);
		field.dispatchEvent(new Event("input", { bubbles: true }));
	});
const paste = (text: string) => type(document.querySelector("textarea"), text);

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
	history.replaceState(null, "", "/meetings");
	vi.unstubAllGlobals();
});

describe("past meetings", () => {
	const past = [{ _id: "p", date: "2027-01-12", status: "cancelled" } as Meeting];
	const archive = [
		archived({ _id: "a1", date: "2026-05-20", chair: "Eline" }),
		archived({ _id: "a2", date: "2026-07-27", secretary: "Åse", name: "Hastemøte" }),
		archived({ _id: "a3", date: "2026-11-24" }),
	];
	const year2027 = [["Våren 2027", "/meetings/p"]];
	const year2026 = [
		["Høsten 2026", "/meetings/archive/a3", "/meetings/archive/a2"],
		["Våren 2026", "/meetings/archive/a1"],
	];
	const groups = () =>
		[...container.querySelectorAll("section[aria-label]")].map((group) => [
			group.getAttribute("aria-label"),
			...[...group.querySelectorAll("a")].map((node) => node.getAttribute("href")),
		]);
	const search = (text: string) => type(container.querySelector("input"), text);

	it("shows one year by semester, newest first", async () => {
		render(past, archive);
		expect(groups()).toEqual(year2027);
		expect(container.textContent).toContain("Avlyst");
		await click("2026");
		render(past, archive);
		expect(location.search).toBe("?year=2026");
		expect(groups()).toEqual(year2026);
		expect(container.textContent).toContain("Juli27.mandagÅseHastemøte");
		expect(button("Legg til tidligere møter")).toBeUndefined();
	});

	it.each([
		["?year=2026", year2026],
		["?year=1999", year2027],
		["?year=2027&search=24.11", [["Høsten 2026", "/meetings/archive/a3"]]],
	])("opens %s", (query, expected) => {
		history.replaceState(null, "", query);
		render(past, archive);
		expect(groups()).toEqual(expected);
	});

	it.each([
		["november 2026", [["Høsten 2026", "/meetings/archive/a3"]]],
		["åSE juli", [["Høsten 2026", "/meetings/archive/a2"]]],
		["eline", [["Våren 2026", "/meetings/archive/a1"]]],
		["hastemøte", [["Høsten 2026", "/meetings/archive/a2"]]],
		["avlyst", year2027],
		["høsten 2026", [year2026[0]]],
		["  ", year2027],
		["åse mai", []],
	])("finds %j", (text, expected) => {
		render(past, archive);
		search(text);
		expect(groups()).toEqual(expected);
		expect(container.textContent?.includes("Ingen møter passer til søket.")).toBe(
			expected.length === 0,
		);
	});

	it.each([
		["?year=2027", "2027", "Eldre"],
		["?year=2019", undefined, "2019"],
		["?year=2019&search=eline", undefined, "Eldre"],
	])("marks the year for %s", (query, recent, earlier) => {
		history.replaceState(null, "", query);
		const dates = ["2024-02-01", "2019-02-01"];
		render(past, [...archive, ...dates.map((date) => archived({ _id: date, date }))]);
		const years = [...container.querySelectorAll('[role="radio"]')];
		expect(years.map(({ textContent }) => textContent)).toEqual(["2027", "2026", "2024"]);
		expect(years.find((node) => node.getAttribute("aria-checked") === "true")?.textContent).toBe(
			recent,
		);
		expect(container.querySelector('[aria-label="Eldre år"]')?.textContent).toBe(earlier);
	});

	it("has no older years to choose with three or fewer", () => {
		render(past, archive);
		expect(container.querySelector('[aria-label="Eldre år"]')).toBeNull();
	});

	it("clears the search when a year is chosen", async () => {
		render(past, archive);
		search("eline");
		expect(location.search).toBe("?year=2027&search=eline");
		await click("2026");
		expect(location.search).toBe("?year=2026");
		expect(container.querySelector("input")?.value).toBe("");
	});

	it("shows a document once", () => {
		const meeting = { _id: "m", date: "2026-11-24", status: "held", docUrl: link } as Meeting;
		render([meeting], [archived({ date: "2026-11-25" })]);
		expect(groups()).toEqual([["Høsten 2026", "/meetings/m"]]);
	});

	it("clears the search when the URL loses it", async () => {
		render(past, archive);
		search("eline");
		render(past, archive);
		history.replaceState(null, "", "/meetings");
		await act(async () => render(past, archive));
		expect(container.querySelector("input")?.value).toBe("");
		expect(groups()).toEqual(year2027);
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
					secretaries: ["Åse"],
					chairs: ["Eline"],
					docId: "document-0000000000000001",
				},
			],
		});
		expect(calls.success).toHaveBeenCalledWith("1 møte er lagt til, og 0 er oppdatert.");
		expect(document.querySelector("textarea")).toBeNull();
	});

	it("locks the rows while they are saved", async () => {
		calls.add.mockReturnValue(new Promise(() => {}));
		render([], []);
		await click("Legg til tidligere møter");
		await paste(`24.11.2026\t\t\t${link}`);
		await click("Legg til 1 møte");
		expect(document.querySelector("textarea")?.disabled).toBe(true);
	});

	it("stops at a row it cannot read", async () => {
		render([], []);
		await click("Legg til tidligere møter");
		await paste(`24.11.2026\t\t\t${link}\n99.11.2026\t\t\t${link}`);
		expect(document.body.textContent).toContain("Rad 2: Datoen må være som 24.11.2026.");
		expect(button("Legg til 1 møte")?.disabled).toBe(true);
	});
});
