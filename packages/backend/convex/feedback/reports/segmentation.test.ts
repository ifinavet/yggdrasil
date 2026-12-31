import { defaultFeedbackFields } from "@workspace/shared/feedback";
import { createReportQuestions } from "@workspace/shared/feedback/report";
import { describe, expect, it } from "vitest";
import type { Doc, Id } from "../../_generated/dataModel";
import { buildSegmentation } from "./segmentation";

type ResponseData = Doc<"formResponses">["data"];

const QUESTIONS = createReportQuestions(defaultFeedbackFields);
const TEXT_KEYS = ["toughts", "improvements", "other"];

const repeatResponse = (count: number, data: ResponseData) =>
	Array.from({ length: count }, () => ({ toughts: "Bra", ...data }));

function buildResponseSegmentation(responses: readonly ResponseData[], questions = QUESTIONS) {
	const responseMap = new Map(
		responses.map((data, index) => [`response-${index}` as Id<"formResponses">, data]),
	);
	const answers = [...responseMap].flatMap(([responseId, data]) =>
		TEXT_KEYS.filter((key) => key in data).map((fieldKey) => ({
			_id: `${responseId}-${fieldKey}` as Id<"feedbackReportAnswers">,
			responseId,
			fieldKey,
			visible: true,
		})),
	);
	return buildSegmentation(questions, answers, responseMap);
}

const listOptions = ({ filters }: ReturnType<typeof buildResponseSegmentation>) =>
	filters.map(({ id, options }) => `${id}: ${options.map(({ label }) => label).join(" / ")}`);

describe("buildSegmentation", () => {
	it.each([
		{
			name: "both filters when every combination has five",
			responses: [
				...repeatResponse(5, { satisfaction: 5, want_to_work: "ja" }),
				...repeatResponse(5, { satisfaction: 4, want_to_work: "nei" }),
				...repeatResponse(5, { satisfaction: 3, want_to_work: "ja" }),
				...repeatResponse(5, { satisfaction: 1, want_to_work: "nei" }),
			],
			options: ["rating: 4 og 5 / 1 til 3", "yesNo: Ja / Nei"],
		},
		{
			name: "one filter when a combination has four",
			responses: [
				...repeatResponse(6, { satisfaction: 5, want_to_work: "ja" }),
				...repeatResponse(6, { satisfaction: 5, want_to_work: "nei" }),
				...repeatResponse(6, { satisfaction: 3, want_to_work: "ja" }),
				...repeatResponse(4, { satisfaction: 3, want_to_work: "nei" }),
			],
			options: ["rating: 4 og 5 / 1 til 3"],
		},
		{
			name: "a higher split when few gave a low rating",
			responses: [
				...repeatResponse(8, { satisfaction: 5, want_to_work: "ja" }),
				...repeatResponse(3, { satisfaction: 4, want_to_work: "ja" }),
				...repeatResponse(2, { satisfaction: 2, want_to_work: "ja" }),
			],
			options: ["rating: 5 / 1 til 4"],
		},
		{
			name: "only the work question when ratings are missing",
			responses: [
				...repeatResponse(5, { want_to_work: "ja" }),
				...repeatResponse(5, { want_to_work: "nei" }),
			],
			options: ["yesNo: Ja / Nei"],
		},
		{
			name: "none when one student left both questions out",
			responses: [
				...repeatResponse(9, { satisfaction: 5, want_to_work: "ja" }),
				...repeatResponse(9, { satisfaction: 1, want_to_work: "nei" }),
				...repeatResponse(1, {}),
			],
			options: [],
		},
		{
			name: "none when everyone answered the same",
			responses: repeatResponse(20, { satisfaction: 5, want_to_work: "ja" }),
			options: [],
		},
		{
			name: "none for a small report",
			responses: repeatResponse(3, { satisfaction: 5, want_to_work: "ja" }),
			options: [],
		},
		{ name: "none without answers", responses: [], options: [] },
	])("offers $name", ({ responses, options }) => {
		expect(listOptions(buildResponseSegmentation(responses))).toEqual(options);
	});

	it("leaves a question with a small group undivided", () => {
		const { filters, filterValuesByAnswer } = buildResponseSegmentation([
			...repeatResponse(6, { satisfaction: 5, other: "Takk" }),
			...repeatResponse(6, { satisfaction: 2 }),
			...repeatResponse(1, { satisfaction: 2, other: "Hei" }),
		]);
		expect(filters).toHaveLength(1);
		expect(filterValuesByAnswer.size).toBe(13);
		expect([...filterValuesByAnswer.keys()].every((id) => id.endsWith("toughts"))).toBe(true);
	});

	it("keeps the rating split when an answer is hidden", () => {
		const responses = new Map(
			[5, 5, 5, 5, 5, 4, 1, 1, 1, 1, 1].map((satisfaction, index) => [
				`response-${index}` as Id<"formResponses">,
				{ satisfaction },
			]),
		);
		const answers = [...responses.keys()].flatMap((responseId) =>
			["toughts", "improvements"].map((fieldKey) => ({
				_id: `${responseId}-${fieldKey}` as Id<"feedbackReportAnswers">,
				responseId,
				fieldKey,
				visible: true,
			})),
		);
		const published = buildSegmentation(QUESTIONS, answers, responses);
		const republished = buildSegmentation(
			QUESTIONS,
			answers.map((answer) => ({ ...answer, visible: answer._id !== "response-10-toughts" })),
			responses,
		);
		expect(republished.filters).toEqual(published.filters);
		expect(republished.filterValuesByAnswer.size).toBe(11);
		for (const [id, filterValues] of republished.filterValuesByAnswer)
			expect(filterValues).toEqual(published.filterValuesByAnswer.get(id));
	});

	it("offers no filter when hidden answers leave every group too small", () => {
		const responses = new Map(
			[5, 5, 5, 5, 5, 1, 1, 1, 1, 1].map((satisfaction, index) => [
				`response-${index}` as Id<"formResponses">,
				{ satisfaction },
			]),
		);
		const answers = [...responses.keys()].map((responseId, index) => ({
			_id: `${responseId}-toughts` as Id<"feedbackReportAnswers">,
			responseId,
			fieldKey: "toughts",
			visible: index > 0,
		}));
		const { filters, filterValuesByAnswer } = buildSegmentation(QUESTIONS, answers, responses);
		expect(filters).toEqual([]);
		expect(filterValuesByAnswer.size).toBe(0);
	});

	it("counts students and not their answers", () => {
		const responseIds = ["a", "b", "c", "d"] as Id<"formResponses">[];
		const answers = responseIds.flatMap((responseId) =>
			["1", "2"].map((suffix) => ({
				_id: `${responseId}${suffix}` as Id<"feedbackReportAnswers">,
				responseId,
				fieldKey: "toughts",
				visible: true,
			})),
		);
		const responses = new Map(
			responseIds.map((id, index) => [id, { satisfaction: index < 2 ? 5 : 1 }]),
		);
		expect(buildSegmentation(QUESTIONS, answers, responses).filters).toEqual([]);
	});

	it.each([
		{
			name: "the event rating before others",
			keys: ["impression", "satisfaction"],
			questionKey: "satisfaction",
		},
		{
			name: "the first rating without an event rating",
			keys: ["impression", "expectation"],
			questionKey: "impression",
		},
	])("splits on $name", ({ keys, questionKey }) => {
		const responses = [
			...repeatResponse(5, { satisfaction: 5, impression: 5, expectation: 5 }),
			...repeatResponse(5, { satisfaction: 1, impression: 1, expectation: 1 }),
		];
		const questions = QUESTIONS.filter(({ key }) => ["toughts", ...keys].includes(key)).sort(
			(a, b) => keys.indexOf(a.key) - keys.indexOf(b.key),
		);
		expect(buildResponseSegmentation(responses, questions).filters[0]?.questionKey).toBe(
			questionKey,
		);
	});

	it.each([
		{ name: "without a rating question", types: ["yesNo", "text"], filterIds: ["yesNo"] },
		{ name: "without a yes or no question", types: ["rating", "text"], filterIds: ["rating"] },
		{ name: "with only text questions", types: ["text"], filterIds: [] },
	])("handles a form $name", ({ types, filterIds }) => {
		const { filters, filterValuesByAnswer } = buildResponseSegmentation(
			[
				...repeatResponse(5, { satisfaction: 5, want_to_work: "ja" }),
				...repeatResponse(5, { satisfaction: 1, want_to_work: "nei" }),
			],
			QUESTIONS.filter(({ type }) => types.includes(type)),
		);
		expect(filters.map(({ id }) => id)).toEqual(filterIds);
		expect(filterValuesByAnswer.size).toBe(filterIds.length * 10);
	});
});
