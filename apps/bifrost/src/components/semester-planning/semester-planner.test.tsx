// @vitest-environment jsdom
import type { api } from "@workspace/backend/convex/api";
import type { Preloaded } from "convex/react";
import { getFunctionName } from "convex/server";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SemesterPlanner } from "./semester-planner";

const state = vi.hoisted(() => ({
	params: "",
	results: {} as Record<string, unknown>,
	replace: vi.fn(),
}));

vi.mock("convex/react", () => ({
	useMutation: () => vi.fn(),
	usePreloadedQuery: (value: unknown) => value,
	useQuery: (reference: never, args: unknown) =>
		args === "skip" ? undefined : state.results[getFunctionName(reference)],
}));
vi.mock("next/navigation", () => ({
	usePathname: () => "/semesterplan",
	useRouter: () => ({ replace: state.replace, push: vi.fn() }),
	useSearchParams: () => new URLSearchParams(state.params),
}));
vi.mock("./settings-tab", () => ({
	SettingsTab: () => "Innstillinger",
	FirstSemester: () => "Nytt",
}));
vi.mock("./plan/add-plan-event", () => ({ AddPlanEventButton: () => "Legg til arrangement" }));

const spring27 = {
	_id: "spring27",
	year: 2027,
	term: "spring",
	status: "open",
	firstDate: "2027-01-19",
	lastDate: "2027-05-04",
};
const autumn26 = { _id: "autumn26", year: 2026, term: "autumn", status: "draft" };
const past = [
	{ year: 2026, term: "autumn" },
	{ year: 2025, term: "autumn" },
];
const event = {
	_id: "planned",
	eventId: "event",
	date: "2025-10-08",
	eventStart: Date.parse("2025-10-08T14:15:00Z"),
	title: "Kurs i fjor",
	companyName: "Solvik AS",
	published: true,
	participationLimit: 40,
	helpers: [],
};

type Queries = typeof api.semesterPlanning.semesters.queries;

let container: HTMLDivElement;
let root: Root;

function render(params: string, canEdit = true) {
	state.params = params;
	act(() =>
		root.render(
			<SemesterPlanner
				preloadedSemesters={[spring27, autumn26] as unknown as Preloaded<Queries["list"]>}
				preloadedPast={past as unknown as Preloaded<Queries["listPast"]>}
				canEdit={canEdit}
			/>,
		),
	);
}

const tabs = () => [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
const button = (label: string) =>
	container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
const removeButtons = () => container.querySelectorAll('button[title="Ta ut av planen"]').length;

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.parse("2026-12-27T12:00:00Z"));
	state.replace.mockClear();
	state.results = {
		"semesterPlanning/semesters/queries:get": { semester: spring27, dates: [] },
		"semesterPlanning/applications/queries:getPlan": [],
		"semesterPlanning/applications/queries:listForSemester": [],
		"semesterPlanning/planEvents/queries:listPast": [event],
	};
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});

afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("SemesterPlanner", () => {
	it("opens the open semester, not the newest past one", () => {
		render("");
		expect(container.querySelector('[role="combobox"]')?.textContent).toBe("Våren 2027");
	});

	it("steps back from planned to past semesters without repeating one", () => {
		render("semester=spring27");
		act(() => button("Forrige semester")?.click());
		expect(state.replace).toHaveBeenLastCalledWith("/semesterplan?semester=autumn26", {
			scroll: false,
		});

		render("semester=autumn26");
		act(() => button("Forrige semester")?.click());
		expect(state.replace).toHaveBeenLastCalledWith("/semesterplan?semester=2025-autumn", {
			scroll: false,
		});

		render("semester=2025-autumn");
		expect(button("Forrige semester")?.disabled).toBe(true);
		expect(button("Neste semester")?.disabled).toBe(false);
	});

	it.each([
		["a semester that was never planned", "semester=2025-autumn&tab=innstillinger", []],
		[
			"a planned semester that has ended",
			"semester=autumn26",
			["Plan", "Fordeling", "Søknader", "Innstillinger"],
		],
	])("shows %s read-only", (_name, params, expectedTabs) => {
		render(params);
		expect(tabs()).toEqual(expectedTabs);
		expect(container.textContent).toContain("Kurs i fjor");
		expect(container.textContent).not.toContain("Legg til arrangement");
		expect(container.textContent).not.toContain("ikke tirsdag/torsdag");
		expect(removeButtons()).toBe(0);
	});

	it("keeps the edit controls in a semester that has not ended", () => {
		state.results["semesterPlanning/planEvents/queries:listForSemester"] = [event];
		state.results["semesterPlanning/semesters/queries:get"] = {
			semester: spring27,
			dates: [{ _id: "date", date: "2027-02-09" }],
		};
		render("semester=spring27");
		expect(container.textContent).toContain("Legg til arrangement");
		expect(removeButtons()).toBeGreaterThan(0);
	});
});
