// @vitest-environment jsdom
import type {
	AnswerFilter,
	FeedbackReport,
	ReportQuestion,
	ReportTextAnswer,
} from "@workspace/shared/feedback/report";
import { toBase64 } from "@workspace/shared/utils";
import { CLOSED_VIEW, type ReportTopic, type ReportView } from "@workspace/ui/lib/report-view";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FeedbackReportView } from "./report";

vi.mock("next/image", () => ({
	default: ({ src, alt }: { src: unknown; alt: string }) => (
		<span data-image={typeof src === "string" ? src : "navet"}>{alt}</span>
	),
}));

const buildQuestion = (
	key: string,
	type: ReportQuestion["type"],
	label: string,
	counts: [string, number][] = [],
): ReportQuestion => ({
	key,
	type,
	label,
	required: true,
	answered: counts.reduce((total, [, count]) => total + count, 0),
	buckets: counts.map(([value, count]) => ({ value, label: value, count })),
});
const RATING_QUESTION = {
	...buildQuestion("satisfaction", "rating", "Hvordan syntes du arrangementet var?", [
		["5", 2],
		["4", 1],
		["3", 0],
	]),
	low: "Veldig dårlig",
	high: "Veldig bra",
};
const WORK_QUESTION = buildQuestion("want_to_work", "yesNo", "Kunne du tenkt deg å jobbe for denne bedriften?", [
	["Ja", 2],
	["Nei", 1],
]);
const COMMENT_QUESTION = buildQuestion("toughts", "text", "Hva syntes du?");
const THEME_QUESTION = {
	...buildQuestion("themes", "options", "Hvilke temaer?", [
		["Sikkerhet", 2],
		["Annet", 1],
	]),
	allowOther: true,
};
const RETURN_QUESTION = buildQuestion("again", "yesNo", "Ville du blitt med igjen?", [
	["Ja", 3],
	["Nei", 0],
]);
const REPORT: FeedbackReport = {
	eventTitle: "Teknisk kveld",
	eventStart: 0,
	companyName: "Fjordbyte",
	companyLogoUrl: null,
	totalResponses: 3,
	questions: [RATING_QUESTION, THEME_QUESTION, COMMENT_QUESTION, WORK_QUESTION, RETURN_QUESTION],
	registrants: {
		bachelor: { [toBase64("Informatikk: språkteknologi")]: { "1": 3, "2": 1 } },
		master: { [toBase64("Data science")]: { "4": 2 } },
	},
};
const ANSWERS: ReportTextAnswer[] = [
	{ id: "1", fieldKey: "themes", text: "Kompilatorer", visible: true },
	{ id: "2", fieldKey: "toughts", text: "Bra opplegg", visible: true },
	{ id: "3", fieldKey: "toughts", text: "Mer mat", visible: true },
	{ id: "4", fieldKey: "toughts", text: "Skjult svar", visible: false },
];

const FILTERS: AnswerFilter[] = [
	{
		id: "rating",
		questionKey: "satisfaction",
		options: [
			{ value: "high", label: "4 og 5" },
			{ value: "low", label: "1 til 3" },
		],
	},
	{
		id: "yesNo",
		questionKey: "want_to_work",
		options: [
			{ value: "ja", label: "Ja" },
			{ value: "nei", label: "Nei" },
		],
	},
];
const GROUPED_ANSWERS: ReportTextAnswer[] = [
	{ text: "Gøy", filterValues: { rating: "high", yesNo: "ja" } },
	{ text: "Fint", filterValues: { rating: "high", yesNo: "nei" } },
	{ text: "Langt", filterValues: { rating: "low", yesNo: "nei" } },
	{ text: "Kompilatorer", fieldKey: "themes" },
].map((answer, index) => ({ id: String(index), fieldKey: "toughts", visible: true, ...answer }));

let container: HTMLDivElement;
let root: Root;
type PreviewProps = Partial<{
	report: Partial<FeedbackReport>;
	answers: ReportTextAnswer[];
	filters: AnswerFilter[];
	initialTopic: ReportTopic;
	canExport: boolean;
}>;
function ReportPreview({ report, answers = ANSWERS, filters = [], initialTopic, canExport }: PreviewProps) {
	const [view, setView] = useState<ReportView>({ ...CLOSED_VIEW, topic: initialTopic ?? null });
	return (
		<FeedbackReportView
			report={{ ...REPORT, ...report }}
			answers={answers}
			filters={filters}
			view={view}
			onViewChange={setView}
			canExport={canExport}
		/>
	);
}
const render = (props: PreviewProps = {}) => act(async () => root.render(<ReportPreview {...props} />));
const findButton = (name: string) => {
	const button = [...container.querySelectorAll<HTMLButtonElement>("button")].find(
		({ textContent, ariaLabel }) => (ariaLabel ?? textContent) === name,
	);
	if (!button) throw new Error(`No button ${name}`);
	return button;
};
const click = (name: string) => act(async () => findButton(name).click());
const clickOption = (name: string) =>
	act(async () =>
		[...container.querySelectorAll<HTMLButtonElement>("[role=radio]")]
			.find(({ textContent }) => textContent === name)
			?.click(),
	);
const listHeadings = () =>
	[...container.querySelectorAll("h2, h3")].map(({ textContent }) => textContent);
const searchAnswers = (value: string) =>
	act(async () => {
		const input = container.querySelector<HTMLInputElement>("input");
		Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
		input?.dispatchEvent(new Event("input", { bubbles: true }));
	});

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
	container = document.body.appendChild(document.createElement("div"));
	root = createRoot(container);
});
afterEach(() => {
	act(() => root.unmount());
	container.remove();
	vi.unstubAllGlobals();
});

describe("FeedbackReportView", () => {
	it("answers the main questions on the first screen", async () => {
		await render();
		expect(listHeadings()).toEqual([
			"Teknisk kveld",
			"Hvem meldte seg på?",
			"Hva syntes de?",
			"Vil de jobbe hos dere?",
			"Hva sa de?",
			"Hva svarte de ellers?",
		]);
		expect(container.textContent).toContain("Arrangementet4,7");
		expect(container.textContent).toContain("2 av 3");
	});

	it("quotes text answers under their question before other choices", async () => {
		await render();
		expect([...container.querySelectorAll("h4")].map(({ textContent }) => textContent)).toEqual([
			"Hva syntes du?",
			"Hvilke temaer? Annet",
		]);
		expect([...container.querySelectorAll("blockquote")].map((quote) => quote.textContent)).toEqual([
			"Bra opplegg",
			"Kompilatorer",
		]);
	});

	it.each([
		{ topic: "Hvem meldte seg på?", texts: ["1. år3", "Data science", "Bachelor4"] },
		{
			topic: "Hva syntes de?",
			texts: ["Hvordan syntes du arrangementet var?", "Veldig dårlig", "Veldig bra"],
		},
		{ topic: "Hva svarte de ellers?", texts: ["Hvilke temaer?", "Sikkerhet2", "Ville du blitt"] },
		{ topic: "Hva sa de?", texts: ["Hva syntes du?", "Mer mat", "Kompilatorer"] },
	])("opens $topic and goes back", async ({ topic, texts }) => {
		await render();
		await click(topic);
		expect(listHeadings()[0]).toBe(topic);
		expect(document.activeElement?.textContent).toBe(topic);
		for (const text of texts) expect(container.textContent).toContain(text);
		await click("Oversikt");
		expect(listHeadings()[0]).toBe("Teknisk kveld");
		expect(document.activeElement).toBe(findButton(topic));
	});

	it("never shows hidden answers", async () => {
		await render({ initialTopic: "comments" });
		expect(container.textContent).not.toContain("Skjult svar");
	});

	it("searches the answers", async () => {
		await render({ initialTopic: "comments" });
		await searchAnswers("mat");
		expect(container.querySelectorAll("blockquote")).toHaveLength(1);
		await searchAnswers("finnes ikke");
		expect(container.textContent).toContain("Ingen treff.");
	});

	it("filters the answers and combines filters", async () => {
		await render({ initialTopic: "comments", filters: FILTERS, answers: GROUPED_ANSWERS });
		const listQuotes = () =>
			[...container.querySelectorAll("blockquote")].map(({ textContent }) => textContent);
		expect(container.textContent).toContain("Hva syntes du?3 svar");
		await clickOption("4 og 5");
		expect(listQuotes()).toEqual(["Gøy", "Fint"]);
		expect(container.textContent).toContain("Hva syntes du?2 av 3");
		expect(container.textContent).toContain("Hvilke temaer? AnnetFor få svar til å deles opp.");
		await clickOption("Nei");
		expect(listQuotes()).toEqual(["Fint"]);
		await clickOption("Alle");
		expect(listQuotes()).toEqual(["Fint", "Langt"]);
	});

	it.each([
		{ name: "the default question", label: undefined, filterName: "Vil jobbe hos dere" },
		{ name: "an edited question", label: "Sommerjobb?", filterName: "Sommerjobb?" },
		{ name: "a missing question", label: null, filterName: null },
	])("names the filter after $name", async ({ label, filterName }) => {
		const questions = [COMMENT_QUESTION, ...(label === null ? [] : [{ ...WORK_QUESTION, label: label ?? WORK_QUESTION.label }])];
		await render({
			report: { questions },
			initialTopic: "comments",
			filters: FILTERS.slice(1),
			answers: GROUPED_ANSWERS,
		});
		const filter = container.querySelector("[data-slot=segmented-control]");
		expect(filter?.previousElementSibling?.textContent ?? null).toBe(filterName);
	});

	it("shows the programs of one degree", async () => {
		await render({ initialTopic: "students" });
		expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
		await click("Master");
		expect(container.querySelector("tbody")?.textContent).toContain("Data science");
		expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
	});

	it.each([
		{ name: "answers", report: { totalResponses: 0 }, answers: [] },
		{ name: "answers or students", report: { totalResponses: 0, registrants: {} }, answers: [] },
	])("says when there are no $name", async ({ report, answers }) => {
		await render({ report, answers });
		expect(container.textContent).toContain("Ingen tilbakemeldinger ble sendt inn.");
		expect(container.textContent).not.toContain("Hva syntes de?");
	});

	it("keeps an edited rating question in full", async () => {
		await render({ report: { questions: [{ ...RATING_QUESTION, label: "Hvordan var lokalet?" }] } });
		expect(container.textContent).toContain("Hvordan var lokalet?4,7");
		expect(container.textContent).not.toContain("Arrangementet4,7");
	});

	it("keeps an edited work question in full", async () => {
		await render({ report: { questions: [{ ...WORK_QUESTION, label: "Vil du ha sommerjobb?" }] } });
		expect(listHeadings()).toContain("Vil du ha sommerjobb?");
		expect(listHeadings()).not.toContain("Vil de jobbe hos dere?");
	});

	it.each([
		{ name: "hidden text", questions: [COMMENT_QUESTION], isShown: true },
		{ name: "no text question", questions: [RATING_QUESTION], isShown: false },
	])("explains missing comments: $name", async ({ questions, isShown }) => {
		await render({ report: { questions }, answers: ANSWERS.slice(3) });
		expect(container.textContent?.includes("Ingen tekstsvar deles.")).toBe(isShown);
	});

	it("falls back to the first screen when the topic is empty", async () => {
		await render({ initialTopic: "comments", answers: [] });
		expect(listHeadings()[0]).toBe("Teknisk kveld");
		expect(listHeadings()).not.toContain("Hva sa de?");
	});

	it("shows a bar instead of dots for many answers", async () => {
		const workQuestion = buildQuestion("want_to_work", "yesNo", "Jobbe her?", [
			["Ja", 150],
			["Nei", 50],
		]);
		await render({ report: { questions: [workQuestion] } });
		expect(container.querySelectorAll(".rounded-full")).toHaveLength(0);
		expect(container.querySelector("[title='Ja: 150']")).not.toBeNull();
	});

	it("shows the company logo", async () => {
		await render({ report: { companyLogoUrl: "https://example.com/logo.png" } });
		expect(container.querySelector("[data-image*=example]")?.textContent).toBe("Fjordbyte");
	});

	it.each([
		{ canExport: true, count: 1 },
		{ canExport: false, count: 0 },
	])("offers the export: $canExport", async ({ canExport, count }) => {
		await render({ canExport });
		expect(container.querySelectorAll("[aria-label='Last ned CSV']")).toHaveLength(count);
	});
});
