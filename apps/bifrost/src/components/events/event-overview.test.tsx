// @vitest-environment jsdom
import type { api } from "@workspace/backend/convex/api";
import { convertOsloDateTime, DAY_MS } from "@workspace/shared/time";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import type { Preloaded } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventLinks } from "./event-nav";
import { EventOverview } from "./event-overview";
import { EventStepsById } from "./steps/event-steps-panel";

const { mutate, capture, replace, ask, toastError, data } = vi.hoisted(() => ({
	mutate: vi.fn(),
	capture: vi.fn(),
	replace: vi.fn(),
	ask: vi.fn(),
	toastError: vi.fn(),
	data: { results: {} as Record<string, unknown>, isPending: false },
}));
const findResult = (reference: never) => data.results[getFunctionName(reference)];
vi.mock("convex/react", () => ({
	useAction: () => vi.fn(),
	useMutation: (reference: never) => (args: object) =>
		mutate(getFunctionName(reference).split(":")[1], args),
	usePreloadedQuery: () => data.results["events/queries:getEvent"],
	useQuery: (reference: never, args: unknown) =>
		args === "skip" ? undefined : findResult(reference),
}));
vi.mock("next/navigation", () => ({
	usePathname: () => "/events/event",
	useRouter: () => ({ replace }),
	useSearchParams: () => new URLSearchParams(),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: toastError } }));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture }) }));
vi.mock("@/components/assistant/assistant-provider", () => ({
	useAssistant: () => ({ ask, conversation: { pending: data.isPending } }),
}));
vi.mock("./event-reminder-box", () => ({ EventReminderBox: () => <p>Påminnelsesmail</p> }));

const START = convertOsloDateTime("2027-01-28", "17:00");
const BEFORE = START - 10 * DAY_MS;
const AFTER = START + 20 * DAY_MS;
const EVENT = {
	_id: "event",
	title: "Teknisk kveld",
	teaser: "Bli med",
	description: "<p>Mat</p>",
	location: "TBD",
	eventStart: START,
	registrationOpens: START - 17 * DAY_MS,
	published: true,
	externalEvent: false,
	completedChecklistSteps: ["promotion"],
	organizers: [{ name: "Ola Nordmann", role: "medhjelper" }],
};
const PREVIOUS = {
	eventId: "previous",
	title: "Forrige kveld",
	eventStart: convertOsloDateTime("2026-02-12", "17:00"),
	rating: 4.3,
	responses: 21,
	hasWrittenAnswers: true,
	registered: 35,
	attended: 30,
	workInterest: 12,
	employmentAnswers: 21,
};
const SUMMARY = {
	registered: 31,
	limit: 40,
	attended: null,
	missingAttendance: 31,
	showUpRate: 0.9,
	report: null,
	previous: PREVIOUS,
};

const PACE = {
	limit: 40,
	registered: 31,
	progress: 0.4,
	projected: 37,
	points: [
		{ progress: 0, at: START - 17 * DAY_MS, actual: 0, projected: null },
		{ progress: 0.4, at: BEFORE, actual: 31, projected: 31 },
		{ progress: 1, at: START, actual: null, projected: 37 },
	],
};

const preloadedEvent = {} as Preloaded<typeof api.events.queries.getEvent>;
let container: HTMLDivElement;
let root: Root;

const render = (element = <EventOverview preloadedEvent={preloadedEvent} />) =>
	act(async () => root.render(<TooltipProvider>{element}</TooltipProvider>));
const findControl = (name: string) => {
	const control = [...document.querySelectorAll<HTMLElement>("button, a")].find(
		({ textContent, ariaLabel }) => ariaLabel === name || textContent?.includes(name),
	);
	if (!control) throw new Error(`No control ${name}`);
	return control;
};
const click = (name: string) => act(async () => findControl(name).click());
const change = (name: string, value: object) => {
	data.results[name] = { ...(data.results[name] as object), ...value };
};
const listValues = (scope = "") =>
	[...container.querySelectorAll(`${scope} dd`)].map(({ textContent }) => textContent);
const listCaptures = () => capture.mock.calls.map(([name]) => name);

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		},
	);
	Element.prototype.scrollIntoView = vi.fn();
	vi.useFakeTimers({ toFake: ["Date"], now: BEFORE });
	vi.clearAllMocks();
	mutate.mockResolvedValue(null);
	data.isPending = false;
	data.results = {
		"events/queries:getEvent": EVENT,
		"events/queries:getLinks": {},
		"events/planning/admin:get": {
			planning: { status: "invited", sentAt: BEFORE },
			submission: null,
			emails: [],
			awaitingConfirmation: false,
			slackErrors: [],
			company: {},
			event: EVENT,
		},
		"events/reminders/queries:getEventReminders": {
			sendable: true,
			info: "",
			approvedAt: null,
			approvedBy: null,
			delivered: false,
		},
		"feedback/delivery/status:getEventFeedbackDelivery": null,
		"events/summary:get": SUMMARY,
		"engagement/queries:paceCurve": PACE,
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

describe("EventOverview", () => {
	it("shows sign-ups, forecast and previous event of planned event", async () => {
		await render();
		expect(container.textContent).toContain("31 av 40 påmeldt");
		expect(container.textContent).toContain("Rundt 33 møter opp");
		expect(container.querySelector("svg[role=img]")?.textContent).toContain(
			"40 plasserTrolig 3731",
		);
		expect(listValues("section[aria-label='Forrige gang']")).toEqual([
			"30 av 35",
			"4,3 av 5",
			"12 av 21",
		]);
		expect(findControl("Rapporten fra forrige gang").getAttribute("href")).toBe(
			"/events/previous/report",
		);
		await click("31 av 40");
		expect(listCaptures()).toEqual(["bifrost-event_registrations_opened"]);
	});

	it.each([
		{ name: "rate", query: "events/summary:get", value: { showUpRate: null } },
		{ name: "projection", query: "engagement/queries:paceCurve", value: { projected: null } },
	])("hides forecast without $name", async ({ query, value }) => {
		change(query, value);
		await render();
		expect(container.textContent).not.toContain("møter opp");
	});

	it.each([
		{ name: "opening", query: "engagement/queries:paceCurve", value: { progress: 0 } },
		{ name: "seat limit", query: "events/summary:get", value: { limit: 0 } },
	])("hides curve without $name", async ({ query, value }) => {
		change(query, value);
		await render();
		expect(container.querySelector("svg[role=img]")).toBeNull();
		expect(container.textContent).toContain("påmeldt");
	});

	it("leaves out unknown results of previous event", async () => {
		change("events/summary:get", {
			previous: { ...PREVIOUS, attended: null, rating: null, employmentAnswers: 0 },
		});
		await render();
		expect(listValues()).toEqual([]);
	});

	it("groups past steps", async () => {
		await render();
		expect(container.textContent).toContain("2 gjort");
		vi.setSystemTime(AFTER);
		await render(<EventOverview key="held" preloadedEvent={preloadedEvent} />);
		expect(container.textContent).toContain("2 gjort, 4 ikke gjort");
	});

	it("puts urgent steps first on phones", async () => {
		await render();
		const phoneSteps = container.querySelector("[aria-label=Steg] .xl\\:hidden > ol");
		expect(phoneSteps?.textContent).toContain("Sted mangler");
		expect(phoneSteps?.textContent).not.toContain("Venter på bedriften");
		expect(container.textContent).toContain("Venter på bedriften");
	});

	it("uses the shortcut of a step", async () => {
		await render(
			<EventOverview preloadedEvent={preloadedEvent}>
				<form>
					<input name="location" />
				</form>
			</EventOverview>,
		);
		await click("Fyll inn sted");
		expect(document.activeElement).toBe(document.querySelector("[name=location]"));
		expect(listCaptures()).toEqual(["bifrost-event_step_action_used"]);
		expect(findControl("Åpne Påmeldte").getAttribute("href")).toBe("/events/event/registrations");
	});

	it("saves and tracks ticks", async () => {
		await render();
		await click("Sted mangler");
		const checkbox = document.querySelector<HTMLElement>("[role=checkbox]");
		await act(async () => checkbox?.click());
		expect(mutate).toHaveBeenCalledExactlyOnceWith("setChecklistStep", {
			eventId: "event",
			stepId: "room",
			completed: true,
		});
		expect(capture).toHaveBeenLastCalledWith("bifrost-event_step_ticked", {
			site: "bifrost",
			eventId: "event",
			task: "room",
			isCompleted: true,
		});
	});

	it("reports refused ticks without tracking them", async () => {
		mutate.mockRejectedValue(new ConvexError("Ukjent sjekklistepunkt."));
		await render();
		await click("Sted mangler");
		await act(async () => document.querySelector<HTMLElement>("[role=checkbox]")?.click());
		expect(toastError).toHaveBeenCalledExactlyOnceWith("Ukjent sjekklistepunkt.");
		expect(listCaptures()).toEqual(["bifrost-event_step_opened"]);
	});

	it("keeps the text task automatic", async () => {
		await render();
		await click("Påmeldingen åpnet");
		const [text, promotion, helpers] =
			document.querySelectorAll<HTMLButtonElement>("[role=checkbox]");
		expect(text?.disabled).toBe(true);
		expect(text?.ariaChecked).toBe("true");
		expect(promotion?.ariaChecked).toBe("true");
		expect(helpers?.ariaChecked).toBe("false");
		expect(document.body.textContent).toContain("Bekreft at Ola Nordmann skal være medhjelper");
	});

	it("focuses the missing field", async () => {
		await render(
			<>
				<EventOverview preloadedEvent={preloadedEvent} />
				<form>
					<input name="location" />
				</form>
			</>,
		);
		await click("Sted mangler");
		await click("Fyll inn sted");
		expect(document.activeElement).toBe(document.querySelector("[name=location]"));
		expect(document.querySelector("[data-slot=popover-content]")).toBeNull();
	});

	it("opens planning and reminder in place", async () => {
		await render();
		await click("Bedriften er invitert");
		await click("Levering og oppfølging");
		expect(replace).toHaveBeenCalledExactlyOnceWith("/events/event?planning=delivery", {
			scroll: false,
		});
		await click("Send påminnelsen");
		const send = [...document.querySelectorAll<HTMLElement>("[data-slot=popover-content] button")];
		await act(async () => send.at(-1)?.click());
		expect(container.textContent).toContain("Påminnelsesmail");
	});

	it("retries undelivered reminders", async () => {
		change("events/reminders/queries:getEventReminders", { approvedAt: BEFORE });
		await render();
		await click("Påminnelsen er på vei ut");
		await click("Prøv igjen");
		expect(mutate).toHaveBeenCalledExactlyOnceWith("retryEventReminder", { eventId: "event" });
	});

	it("asks about the previous event", async () => {
		await render();
		await click("Hva sa studentene?");
		expect(ask).toHaveBeenCalledExactlyOnceWith(
			"Hva syntes studentene om «Forrige kveld» 12. februar 2026, og hva bør vi gjøre bedre denne gangen?",
		);
		expect(listCaptures()).toEqual(["bifrost-event_assistant_asked"]);
	});

	it("waits for the running answer", async () => {
		data.isPending = true;
		await render();
		expect((findControl("Hva sa studentene?") as HTMLButtonElement).disabled).toBe(true);
	});

	it("hides the question without enough answers", async () => {
		change("events/summary:get", { previous: { ...PREVIOUS, hasWrittenAnswers: false } });
		await render();
		expect(container.textContent).not.toContain("Hva sa studentene?");
	});

	it("shows results of held event", async () => {
		vi.setSystemTime(AFTER);
		change("events/summary:get", {
			registered: 37,
			attended: 34,
			missingAttendance: 0,
			report: { status: "approved", rating: 4.6, responses: 26, hasWrittenAnswers: true },
		});
		data.results["feedback/delivery/status:getEventFeedbackDelivery"] = {
			status: "closed",
			opensAt: START,
			closesAt: AFTER,
			responded: 26,
			invited: 34,
		};
		await render();
		expect(listValues()).toEqual(["34 av 37", "26 av 34", "4,6 av 5"]);
		expect(findControl("Forrige gang").getAttribute("href")).toBe("/events/previous/report");
		expect(container.textContent).not.toContain("påmeldt");
		await click("Hva sa studentene?");
		expect(ask.mock.calls[0]?.[0]).toContain("«Teknisk kveld» 28. januar 2027");
	});

	it("leaves out sign-ups of external event", async () => {
		change("events/queries:getEvent", { externalEvent: true });
		data.results["events/planning/admin:get"] = undefined;
		await render();
		expect(container.textContent).toContain("Kontakt bedriften");
		expect(container.textContent).not.toContain("påmeldt");
	});
});

describe("EventStepsById", () => {
	it("links to the event page", async () => {
		await render(<EventStepsById eventId={"event" as never} />);
		await click("Bedriften er invitert");
		expect(findControl("Levering og oppfølging").getAttribute("href")).toBe(
			"/events/event?planning=delivery",
		);
	});
});

describe("EventLinks", () => {
	it.each([
		{ links: {}, names: [] },
		{ links: { companyId: "company" }, names: ["Bedriftsprofil"] },
		{
			links: { companyId: "company", applicationId: "application" },
			names: ["Søknad", "Bedriftsprofil"],
		},
	])("$names", async ({ links, names }) => {
		data.results["events/queries:getLinks"] = links;
		await render(<EventLinks identifier="event" />);
		expect([...container.querySelectorAll("a")].map(({ ariaLabel }) => ariaLabel)).toEqual(names);
	});
});
