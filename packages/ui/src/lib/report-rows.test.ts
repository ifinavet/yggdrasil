import { defaultFeedbackFields } from "@workspace/shared/feedback";
import type { ReportQuestion, ReportTextAnswer } from "@workspace/shared/feedback/report";
import { toBase64 } from "@workspace/shared/utils";
import { describe, expect, it } from "vitest";
import {
	buildQuestionResults,
	buildQuestionRow,
	groupAnswers,
	summarizeStudies,
} from "./report-rows";

const buildQuestion = (
	key: string,
	type: ReportQuestion["type"],
	counts: Record<string, number>,
	answered: number,
): ReportQuestion => ({
	key,
	type,
	label: defaultFeedbackFields.find((field) => field.key === key)?.label ?? "Hele spørsmålet?",
	required: true,
	answered,
	buckets: Object.entries(counts).map(([label, count]) => ({ value: label, label, count })),
});

const RATING = new Map([
	["5", 2],
	["4", 1],
	["3", 0],
	["2", 0],
	["1", 1],
]);
const buildRating = (key: string, answered = 4): ReportQuestion => ({
	...buildQuestion(key, "rating", {}, answered),
	buckets: [...RATING].map(([value, count]) => ({
		value,
		label: value,
		count: answered ? count : 0,
	})),
});

const REWRITTEN = { label: "Omskrevet spørsmål?" };

describe("buildQuestionRow", () => {
	it.each([
		["known rating", buildRating("satisfaction"), "Arrangementet", "3,8", undefined],
		[
			"rewritten rating",
			{ ...buildRating("satisfaction"), ...REWRITTEN },
			REWRITTEN.label,
			"3,8",
			undefined,
		],
		[
			"rewritten job interest",
			{ ...buildQuestion("want_to_work", "yesNo", { Ja: 3, Nei: 1 }, 4), ...REWRITTEN },
			REWRITTEN.label,
			"3",
			"av 4",
		],
		[
			"rewritten channel",
			{ ...buildQuestion("word_of_mouth", "options", { Venner: 2 }, 2), ...REWRITTEN },
			REWRITTEN.label,
			"2",
			"av 2",
		],
		["custom rating", buildRating("mentor"), "Hele spørsmålet?", "3,8", undefined],
		["unanswered rating", buildRating("impression", 0), "Bedriften", "0", "svar"],
		[
			"job interest",
			buildQuestion("want_to_work", "yesNo", { Ja: 3, Nei: 1 }, 4),
			"Vil jobbe der",
			"3",
			"av 4",
		],
		[
			"custom options",
			buildQuestion("topics", "options", { Design: 1, Sikkerhet: 2 }, 3),
			"Hele spørsmålet?",
			"2",
			"av 3",
		],
		[
			"channel with a common noun",
			buildQuestion("word_of_mouth", "options", { Instagram: 1, Venner: 2 }, 3),
			"Via venner",
			"2",
			"av 3",
		],
		[
			"channel with a proper noun",
			buildQuestion("word_of_mouth", "options", { "Ifinavet.no": 2, Venner: 1 }, 3),
			"Via Ifinavet.no",
			"2",
			"av 3",
		],
		[
			"unanswered channel",
			buildQuestion("word_of_mouth", "options", { Venner: 0 }, 0),
			"Hvordan fikk du vite om arrangementet?",
			"0",
			"av 0",
		],
	])("summarizes a %s", (_name, question, name, value, unit) => {
		const row = buildQuestionRow(question);
		expect([row.name, row.value, row.unit]).toEqual([name, value, unit]);
	});

	it("shades the best rating strongest and shows it last", () => {
		const { segments } = buildQuestionRow(buildRating("satisfaction"));
		expect(segments.map(({ label }) => label)).toEqual(["1", "2", "3", "4", "5"]);
		expect(segments.at(-1)?.shade).toBe(1);
		expect(segments[0]?.shade).toBeLessThan(segments[1]?.shade ?? 0);
	});

	it("orders options by count without changing the question", () => {
		const question = buildQuestion("topics", "options", { A: 1, B: 3, C: 2 }, 6);
		expect(buildQuestionRow(question).segments.map(({ label }) => label)).toEqual(["B", "C", "A"]);
		expect(question.buckets.map(({ label }) => label)).toEqual(["A", "B", "C"]);
	});
});

describe("choice named like the write-in choice", () => {
	const question: ReportQuestion = {
		...buildQuestion("topics", "options", {}, 3),
		allowOther: true,
		buckets: [
			{ value: "Annet", label: "Annet", count: 2 },
			{ value: "", label: "Annet", count: 1 },
		],
	};
	it.each([
		["segments", buildQuestionRow(question).segments],
		["results", buildQuestionResults(question)],
	])("keeps separate ids in %s", (_name, rows) => {
		expect(rows.map(({ id }) => id)).toEqual(["Annet", ""]);
	});
});

describe("buildQuestionResults", () => {
	it.each([
		["answered", { Ja: 3, Nei: 1 }, 4, [0.75, 0.25]],
		["unanswered", { Ja: 0, Nei: 0 }, 0, [0, 0]],
	])("calculates shares for an %s question", (_name, counts, answered, shares) => {
		const results = buildQuestionResults(buildQuestion("again", "yesNo", counts, answered));
		expect(results.map(({ share }) => share)).toEqual(shares);
	});
});

describe("summarizeStudies", () => {
	it("leads with the largest degree and adds programs up across degrees", () => {
		const studies = summarizeStudies({
			master: { [toBase64("Design")]: { "4": 1 } },
			bachelor: { [toBase64("Design")]: { "1": 1 }, [toBase64("Data")]: { "2": 1 } },
		});
		expect(studies?.row).toMatchObject({ name: "Bachelor", value: "2", unit: "av 3" });
		expect(studies?.programs).toEqual([
			{ label: "Design", value: "2", share: 1 },
			{ label: "Data", value: "1", share: 0.5 },
		]);
	});

	it("is empty without registrants", () => {
		expect(summarizeStudies({})).toBeNull();
	});
});

describe("groupAnswers", () => {
	const answer = (id: string, fieldKey: string): ReportTextAnswer => ({
		id,
		fieldKey,
		text: id,
		visible: true,
	});
	it("groups written answers per question and leaves out empty questions", () => {
		const questions = [
			buildQuestion("tips", "text", {}, 1),
			buildQuestion("empty", "text", {}, 0),
			{ ...buildQuestion("topics", "options", { A: 1 }, 2), allowOther: true },
			buildQuestion("satisfaction", "rating", {}, 0),
		];
		const groups = groupAnswers(questions, [answer("a", "tips"), answer("b", "topics")]);
		expect(groups.map(({ label, answers }) => [label, answers.map(({ id }) => id)])).toEqual([
			["Hele spørsmålet?", ["a"]],
			["Hele spørsmålet? Annet", ["b"]],
		]);
	});
});
