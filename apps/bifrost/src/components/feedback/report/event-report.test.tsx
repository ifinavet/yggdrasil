// @vitest-environment jsdom
import type { api } from "@workspace/backend/convex/api";
import { type ReportQuestion, reportAccessDeniedMessage } from "@workspace/shared/feedback/report";
import { toBase64 } from "@workspace/shared/utils";
import { TooltipProvider } from "@workspace/ui/components/tooltip";
import type { Preloaded } from "convex/react";
import { getFunctionName } from "convex/server";
import { ConvexError } from "convex/values";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EventReport } from "./event-report";

const { mutate, capture, toastError, downloadFile, data } = vi.hoisted(() => ({
	mutate: vi.fn(),
	capture: vi.fn(),
	toastError: vi.fn(),
	downloadFile: vi.fn(),
	data: { results: {} as Record<string, unknown> },
}));
const findResult = (reference: never, args: unknown) =>
	args === "skip" ? undefined : data.results[getFunctionName(reference)];
vi.mock("convex/react", () => ({
	useAction: () => vi.fn(),
	useMutation: (reference: never) => (args: object) =>
		mutate(getFunctionName(reference).split(":")[1], args),
	usePreloadedQuery: () => data.results["events/queries:getEvent"],
	useQuery: (reference: never, args: unknown) => findResult(reference, args),
	usePaginatedQuery: (reference: never, args: unknown) => ({
		results: findResult(reference, args) ?? [],
		status: args === "skip" ? "LoadingFirstPage" : "Exhausted",
		loadMore: vi.fn(),
	}),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: toastError } }));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture }) }));
vi.mock("@workspace/ui/lib/download-file", () => ({ downloadFile }));
vi.mock("next/image", () => ({ default: () => null }));

const REPORT = "feedback/reports/queries:getEventReport";
const LIVE = "feedback/reports/live:getLiveReport";
const DELIVERY = "feedback/delivery/status:getEventFeedbackDelivery";
const ANSWERS = "feedback/reports/queries:getReportAnswers";
const COMPANY_REPORT = "feedback/reports/queries:getCompanyReport";
const EVENT = "events/queries:getEvent";

const QUESTIONS: ReportQuestion[] = [
	{
		key: "satisfaction",
		type: "rating",
		label: "Hvordan syntes du arrangementet var?",
		required: true,
		answered: 3,
		buckets: [
			{ value: "5", label: "5", count: 2 },
			{ value: "4", label: "4", count: 1 },
		],
	},
	{
		key: "toughts",
		type: "text",
		label: "Hva syntes du?",
		required: true,
		answered: 6,
		buckets: [],
	},
];
const ANSWER_LIST = ["Bra", "Fint", "Gøy", "Langt", "Kaldt", "Kjedelig"].map((text, index) => ({
	id: `answer-${index}`,
	fieldKey: "toughts",
	text,
	visible: text !== "Kjedelig",
}));
const CHANNEL_QUESTION: ReportQuestion = {
	key: "word_of_mouth",
	type: "options",
	label: "Hvordan fikk du vite om arrangementet?",
	required: true,
	answered: 6,
	buckets: [{ value: "Venner", label: "Venner", count: 6 }],
};
const CHANNEL_ANSWER = {
	id: "answer-channel",
	fieldKey: "word_of_mouth",
	text: "Oppslag i kantina",
	visible: true,
};
const PREPARED = {
	_id: "report",
	status: "draft",
	revision: 7,
	isClosed: false,
	recipientEmail: "kari@bedrift.example",
	eventTitle: "Teknisk kveld",
	eventStart: 0,
	companyName: "Bedrift",
	companyLogoUrl: null,
	totalResponses: 6,
	questions: QUESTIONS,
};
const DELIVERED = {
	status: "closed",
	opensAt: 0,
	closesAt: 0,
	failure: undefined,
	rounds: [],
	invited: 8,
	responded: 6,
	skippedOrganizers: 0,
	failed: 0,
};
const REGISTRANTS = { bachelor: { [toBase64("Informatikk")]: { "1": 4 } } };

const buildReport = (report: object | null, campaignStatus = "closed") => ({
	enabled: true,
	campaignId: "campaign",
	campaignStatus,
	report: report && { ...PREPARED, ...report },
});

let container: HTMLDivElement;
let root: Root;
const render = (registrants: typeof REGISTRANTS | object = REGISTRANTS) =>
	act(async () =>
		root.render(
			<TooltipProvider>
				<EventReport
					preloadedEvent={{} as Preloaded<typeof api.events.queries.getEvent>}
					registrants={registrants as typeof REGISTRANTS}
				/>
			</TooltipProvider>,
		),
	);
const listControls = () => [
	...document.querySelectorAll<HTMLButtonElement>("button, [role=menuitem]"),
];
const matchesName = ({ textContent, ariaLabel }: HTMLElement, name: string) =>
	ariaLabel === name || textContent === name;
const findControl = (name: string) => {
	const control = listControls().find((element) => matchesName(element, name));
	if (!control) throw new Error(`No control ${name}`);
	return control;
};
const hasControl = (name: string) => listControls().some((element) => matchesName(element, name));
const click = (name: string) => act(async () => findControl(name).click());
const findRow = (name: string) => {
	const row = [...container.querySelectorAll<HTMLButtonElement>("li > button")].find(
		({ textContent }) => textContent?.startsWith(name),
	);
	if (!row) throw new Error(`No row ${name}`);
	return row;
};
const openRow = (name: string) => act(async () => findRow(name).click());
const openMenu = () =>
	act(async () =>
		findControl("Mer").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })),
	);
const listTools = () =>
	[...document.querySelectorAll("[role=menuitem]")].map(({ textContent }) => textContent);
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
	vi.clearAllMocks();
	mutate.mockResolvedValue(null);
	data.results = {
		[EVENT]: { _id: "event" },
		[REPORT]: buildReport({}),
		[ANSWERS]: ANSWER_LIST,
		[DELIVERY]: DELIVERED,
	};
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
});

describe("EventReport", () => {
	it("sums the report up in one line per question", async () => {
		await render();
		expect(container.querySelector("h2")?.textContent).toBe("6 av 8 svarte");
		expect(findRow("Arrangementet").textContent).toBe("Arrangementet4,7");
		expect(findRow("Kommentarer").textContent).toBe("Kommentarer1 skjult6");
		expect(findRow("Bachelor").textContent).toBe("Bachelor4 av 4");
		expect(container.textContent).not.toContain("Hvordan syntes du arrangementet var?");
	});

	it("opens and closes the details of a row", async () => {
		await render();
		await openRow("Arrangementet");
		expect(findRow("Arrangementet").ariaExpanded).toBe("true");
		expect(container.textContent).toContain("Hvordan syntes du arrangementet var?");
		await openRow("Arrangementet");
		expect(container.textContent).not.toContain("Hvordan syntes du arrangementet var?");
		expect(capture).toHaveBeenCalledExactlyOnceWith("bifrost-event_report_row_opened", {
			site: "bifrost",
			eventId: "event",
			row: "rating",
		});
	});

	it("shows a few answers first", async () => {
		await render();
		await openRow("Kommentarer");
		expect(container.querySelectorAll("blockquote")).toHaveLength(4);
		await click("2 til");
		expect(container.querySelectorAll("blockquote")).toHaveLength(6);
	});

	it.each([
		{ name: "hides", control: "Skjul svaret fra rapporten: Bra", id: "answer-0", visible: false },
		{
			name: "restores",
			control: "Vis svaret i rapporten: Kjedelig",
			id: "answer-5",
			visible: true,
		},
	])("$name an answer", async ({ control, id, visible }) => {
		await render();
		await openRow("Kommentarer");
		await click("2 til");
		await click(control);
		expect(mutate).toHaveBeenCalledExactlyOnceWith("setAnswerVisibility", {
			reportId: "report",
			revision: 7,
			answerId: id,
			visible,
		});
		expect(listCaptures()).toContain("bifrost-event_report_answer_toggled");
	});

	it("reports a failed answer change", async () => {
		mutate.mockRejectedValue(new ConvexError("Rapporten er endret."));
		await render();
		await openRow("Kommentarer");
		await click("Skjul svaret fra rapporten: Bra");
		expect(toastError).toHaveBeenCalledWith("Rapporten er endret.");
		expect(listCaptures()).not.toContain("bifrost-event_report_answer_toggled");
	});

	it("approves and sends to the recipient", async () => {
		await render();
		await click("Send");
		expect(document.querySelector("input")?.value).toBe("kari@bedrift.example");
		await click("Godkjenn og send");
		expect(mutate).toHaveBeenCalledExactlyOnceWith("approve", {
			reportId: "report",
			revision: 7,
			recipientEmail: "kari@bedrift.example",
		});
		expect(hasControl("Godkjenn og send")).toBe(false);
		expect(listCaptures()).toEqual(["bifrost-event_report_previewed", "bifrost-event_report_sent"]);
	});

	it.each([
		{ name: "invalid recipient", report: { recipientEmail: "kari" }, text: "gyldig e-postadresse" },
		{ name: "missing recipient", report: { recipientEmail: "" }, text: "gyldig e-postadresse" },
	])("stops an $name", async ({ report, text }) => {
		data.results[REPORT] = buildReport(report);
		await render();
		await click("Send");
		await click("Godkjenn og send");
		expect(mutate).not.toHaveBeenCalled();
		expect(document.body.textContent).toContain(text);
	});

	it("keeps the form open when sending fails", async () => {
		mutate.mockRejectedValue(new ConvexError("Rapporten er endret."));
		await render();
		await click("Send");
		await click("Godkjenn og send");
		expect(document.querySelector("[role=alert]")?.textContent).toBe("Rapporten er endret.");
		expect(listCaptures()).not.toContain("bifrost-event_report_sent");
	});

	it.each([
		{ name: "before sending", report: {}, control: "Send" },
		{
			name: "after sending",
			report: { status: "approved", deliveryStatus: "delivered" },
			control: "Sendt",
		},
	])("shows the company report $name", async ({ report, control }) => {
		data.results[REPORT] = buildReport({ ...report, questions: [...QUESTIONS, CHANNEL_QUESTION] });
		data.results[ANSWERS] = [...ANSWER_LIST, CHANNEL_ANSWER];
		data.results[COMPANY_REPORT] = {
			report: PREPARED,
			answers: ANSWER_LIST.filter(({ visible }) => visible),
			filters: [],
		};
		await render();
		expect(findRow("Via venner")).toBeDefined();
		await click(control);
		await click("Hva sa de?");
		const preview = document.querySelector("[role=dialog]")?.textContent;
		expect(preview).toContain("Hva syntes du?");
		expect(preview).toContain("Langt");
		expect(preview).not.toContain("Kjedelig");
		expect(preview).not.toContain(CHANNEL_QUESTION.label);
		expect(preview).not.toContain(CHANNEL_ANSWER.text);
	});

	it("cannot send a report without answers", async () => {
		data.results[REPORT] = buildReport({ totalResponses: 0 });
		data.results[DELIVERY] = { ...DELIVERED, responded: 0 };
		await render();
		expect(container.querySelector("h2")?.textContent).toBe("0 av 8 svarte");
		expect(container.querySelectorAll("li")).toHaveLength(1);
		await click("Send");
		expect(findControl("Godkjenn og send").disabled).toBe(true);
		expect(document.body.textContent).toContain("Rapporten har ingen svar og kan ikke sendes.");
	});

	it.each([
		{ deliveryStatus: undefined, button: "Sendes", canRetry: false },
		{ deliveryStatus: "queued", button: "Sendes", canRetry: false },
		{ deliveryStatus: "delivered", button: "Sendt", canRetry: false },
		{ deliveryStatus: "failed", button: "Ikke sendt", canRetry: true },
	])("shows delivery $deliveryStatus as $button", async ({ deliveryStatus, button, canRetry }) => {
		data.results[REPORT] = buildReport({ status: "approved", deliveryStatus });
		await render();
		await openRow("Kommentarer");
		expect(findControl("Skjul svaret fra rapporten: Bra").disabled).toBe(true);
		await click(button);
		expect(hasControl("Prøv på nytt")).toBe(canRetry);
		await click(canRetry ? "Prøv på nytt" : "Trekk tilbake tilgang");
		expect(mutate).toHaveBeenCalledExactlyOnceWith(canRetry ? "retryDelivery" : "revoke", {
			reportId: "report",
			revision: 7,
		});
	});

	it("says when access is withdrawn and can send again", async () => {
		data.results[REPORT] = buildReport({ status: "revoked" });
		await render();
		expect(container.textContent).toContain("Tilgangen er trukket tilbake");
		expect(hasControl("Send")).toBe(true);
	});

	it("locks a report past its retention date", async () => {
		data.results[REPORT] = buildReport({ isClosed: true });
		await render();
		await openRow("Kommentarer");
		expect(hasControl("Send")).toBe(false);
		expect(hasControl("Skjul svaret fra rapporten: Bra")).toBe(false);
		expect(findRow("Arrangementet")).toBeDefined();
	});

	it("follows answers live and can close early", async () => {
		data.results[REPORT] = buildReport(null, "open");
		data.results[LIVE] = { report: PREPARED, answers: ANSWER_LIST };
		data.results[DELIVERY] = { ...DELIVERED, status: "open" };
		await render();
		expect(findRow("Arrangementet")).toBeDefined();
		expect(hasControl("Send")).toBe(false);
		await openRow("Kommentarer");
		expect(hasControl("Skjul svaret fra rapporten: Bra")).toBe(false);
		await click("Lag rapport nå");
		await act(async () =>
			listControls()
				.filter((element) => matchesName(element, "Lag rapport nå"))
				.at(-1)
				?.click(),
		);
		expect(mutate).toHaveBeenCalledExactlyOnceWith("closeEventFeedback", { eventId: "event" });
		expect(listCaptures()).toContain("bifrost-event_report_closed_early");
	});

	it("prepares a missing report", async () => {
		data.results[REPORT] = buildReport(null);
		await render();
		expect(mutate).toHaveBeenCalledExactlyOnceWith("prepare", { campaignId: "campaign" });
		expect(container.querySelector("output")?.textContent).toBe("Klargjør rapport …");
	});

	it.each([
		{ name: "report", value: { [REPORT]: undefined, [DELIVERY]: null } },
		{ name: "delivery", value: { [DELIVERY]: undefined } },
	])("waits for the $name before counting answers", async ({ value }) => {
		Object.assign(data.results, value);
		await render();
		expect(container.querySelector("h2")).toBeNull();
	});

	it("does not claim zero answers without access", async () => {
		data.results[REPORT] = { enabled: false, canView: false };
		data.results[DELIVERY] = null;
		await render();
		expect(container.querySelector("h2")?.textContent).toBe("Rapport");
	});

	it("says when preparation fails", async () => {
		mutate.mockRejectedValue(new Error("offline"));
		data.results[REPORT] = buildReport(null);
		await render();
		expect(container.querySelector("[role=alert]")?.textContent).toContain(
			"Kunne ikke klargjøre rapporten",
		);
	});

	it("hides the answers from people without access", async () => {
		data.results[REPORT] = { enabled: false, canView: false };
		await render();
		expect(container.textContent).toContain(reportAccessDeniedMessage);
		expect(container.querySelectorAll("li")).toHaveLength(1);
		expect(hasControl("Send")).toBe(false);
		await openMenu();
		expect(listTools()).not.toContain("Slik ser bedriften den");
	});

	it("shows only studies and tools before the form is planned", async () => {
		data.results[REPORT] = null;
		data.results[DELIVERY] = null;
		await render();
		expect(container.querySelector("h2")?.textContent).toBe("Ingen svar");
		await openMenu();
		expect(listTools()).toEqual(["Send skjema til én", "Innstillinger", "Studiedata som CSV"]);
	});

	it("keeps every tool in the menu", async () => {
		await render();
		await openMenu();
		expect(listTools()).toEqual([
			"Send skjema til én",
			"Utsending",
			"Innstillinger",
			"Studiedata som CSV",
		]);
		await click("Utsending");
		expect(document.querySelector("[role=dialog]")?.textContent).toContain("Levert");
		expect(capture).toHaveBeenCalledWith(
			"bifrost-event_report_tool_opened",
			expect.objectContaining({ tool: "delivery" }),
		);
	});

	it("downloads the study counts", async () => {
		await render();
		await openMenu();
		await click("Studiedata som CSV");
		await vi.waitFor(() =>
			expect(downloadFile).toHaveBeenCalledExactlyOnceWith(
				"\uFEFFGrad;Linje;År;Antall\r\nBachelor;Informatikk;1;4",
				"grades.csv",
				"text/csv",
			),
		);
	});

	it("shows an archived report with only the company view", async () => {
		data.results[EVENT] = { _id: "event", importedTurnout: { registered: 3 } };
		data.results[REPORT] = buildReport({ isClosed: true });
		data.results[DELIVERY] = null;
		await render({});
		expect(container.querySelector("h2")?.textContent).toBe("6 svar");
		await openMenu();
		expect(listTools()).toEqual(["Slik ser bedriften den"]);
	});

	it("hides the menu of an archived event without a report", async () => {
		data.results[EVENT] = { _id: "event", importedTurnout: { registered: 3 } };
		data.results[REPORT] = null;
		data.results[DELIVERY] = null;
		await render({});
		expect(hasControl("Mer")).toBe(false);
	});

	it.each([
		{ value: { failed: 1 }, text: "1 utsendelse feilet." },
		{ value: { failed: 3 }, text: "3 utsendelser feilet." },
		{ value: { status: "cancelled", failure: "Skjemaet mangler." }, text: "Skjemaet mangler." },
	])("warns with $text", async ({ value, text }) => {
		data.results[DELIVERY] = { ...DELIVERED, ...value };
		await render();
		expect(container.querySelector("[role=alert]")?.textContent).toContain(text);
	});
});
