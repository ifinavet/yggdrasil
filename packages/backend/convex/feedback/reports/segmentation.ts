import type { AnswerFilter, FilterValues, ReportQuestion } from "@workspace/shared/feedback/report";
import { rollup } from "d3-array";
import type { Doc, Id } from "../../_generated/dataModel";
import { MIN_GROUP_FOR_ANONYMITY } from "../../assistant/anonymity";

type TextAnswer = Pick<Doc<"feedbackReportAnswers">, "_id" | "responseId" | "fieldKey" | "visible">;
type ResponseData = Doc<"formResponses">["data"];
type ResponseMap = ReadonlyMap<Id<"formResponses">, ResponseData>;
type Segmenter = Readonly<{
	filter: AnswerFilter;
	findGroup: (data: ResponseData) => string | undefined;
}>;
type Segmentation = Readonly<{
	filters: AnswerFilter[];
	filterValuesByAnswer: ReadonlyMap<Id<"feedbackReportAnswers">, FilterValues>;
}>;

const RATING_SPLITS = [
	{ minimum: 4, high: "4 og 5", low: "1 til 3" },
	{ minimum: 5, high: "5", low: "1 til 4" },
];

function buildRatingSegmenter(
	{ key }: ReportQuestion,
	{ minimum, high, low }: (typeof RATING_SPLITS)[number],
): Segmenter {
	return {
		filter: {
			id: "rating",
			questionKey: key,
			options: [
				{ value: "high", label: high },
				{ value: "low", label: low },
			],
		},
		findGroup: ({ [key]: rating }) => {
			if (typeof rating !== "number") return undefined;
			return rating >= minimum ? "high" : "low";
		},
	};
}

function buildYesNoSegmenter({ key, buckets }: ReportQuestion): Segmenter {
	const options = buckets.map(({ value, label }) => ({ value, label }));
	return {
		filter: { id: "yesNo", questionKey: key, options },
		findGroup: ({ [key]: answer }) => options.find(({ value }) => value === answer)?.value,
	};
}

function findQuestion(
	questions: readonly ReportQuestion[],
	type: ReportQuestion["type"],
	preferredKey: string,
) {
	const candidates = questions.filter((question) => question.type === type);
	return candidates.find(({ key }) => key === preferredKey) ?? candidates[0];
}

function listSegmenterSets(questions: readonly ReportQuestion[]): Segmenter[][] {
	const rating = findQuestion(questions, "rating", "satisfaction");
	const yesNo = findQuestion(questions, "yesNo", "want_to_work");
	const ratingSets = rating
		? RATING_SPLITS.map((split) => [buildRatingSegmenter(rating, split)])
		: [];
	if (!yesNo) return ratingSets;
	const yesNoSet = [buildYesNoSegmenter(yesNo)];
	return [...ratingSets.map((set) => [...set, ...yesNoSet]), ...ratingSets, yesNoSet];
}

function groupQuestionAnswers(
	answers: readonly TextAnswer[],
	segmenters: readonly Segmenter[],
	responses: ResponseMap,
) {
	if (segmenters.length === 0) return [];
	const rows = answers.map(({ _id, responseId }) => {
		const data = responses.get(responseId) ?? {};
		return {
			_id,
			responseId,
			groups: segmenters.map(({ findGroup }) => findGroup(data)),
		};
	});
	if (rows.some(({ groups }) => groups.includes(undefined))) return [];
	const isDivided = segmenters.every(
		(_, index) => new Set(rows.map(({ groups }) => groups[index])).size > 1,
	);
	const respondentsByCell = rollup(
		rows,
		(cell) => new Set(cell.map(({ responseId }) => responseId)).size,
		({ groups }) => groups.join(),
	);
	const isAnonymous = [...respondentsByCell.values()].every(
		(respondents) => respondents >= MIN_GROUP_FOR_ANONYMITY,
	);
	if (!isDivided || !isAnonymous) return [];
	return rows.map(({ _id, groups }) => ({
		_id,
		filterValues: Object.fromEntries(
			segmenters.map(({ filter }, index) => [filter.id, groups[index]]),
		) as FilterValues,
	}));
}

const groupReportAnswers = (
	questions: readonly ReportQuestion[],
	answers: readonly TextAnswer[],
	segmenters: readonly Segmenter[],
	responses: ResponseMap,
) =>
	questions.flatMap(({ key }) =>
		groupQuestionAnswers(
			answers.filter(({ fieldKey }) => fieldKey === key),
			segmenters,
			responses,
		),
	);

function selectSegmenters(
	questions: readonly ReportQuestion[],
	answers: readonly TextAnswer[],
	responses: ResponseMap,
) {
	const candidates = listSegmenterSets(questions).map((segmenters) => ({
		segmenters,
		coverage: groupReportAnswers(questions, answers, segmenters, responses).length,
	}));
	const [widest] = candidates.sort((a, b) => b.coverage - a.coverage);
	return widest?.segmenters ?? [];
}

export function buildSegmentation(
	questions: readonly ReportQuestion[],
	answers: readonly TextAnswer[],
	responses: ResponseMap,
): Segmentation {
	const segmenters = selectSegmenters(questions, answers, responses);
	const rows = groupReportAnswers(
		questions,
		answers.filter(({ visible }) => visible),
		segmenters,
		responses,
	);
	return {
		filters: rows.length > 0 ? segmenters.map(({ filter }) => filter) : [],
		filterValuesByAnswer: new Map(rows.map(({ _id, filterValues }) => [_id, filterValues])),
	};
}
