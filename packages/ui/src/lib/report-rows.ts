import { getDegreeName } from "@workspace/shared/constants";
import { defaultFeedbackFields } from "@workspace/shared/feedback";
import {
	type AnswerFilter,
	channelQuestionKey,
	countRegistrants,
	type RegistrantStatistics,
	type ReportBucket,
	type ReportQuestion,
	type ReportTextAnswer,
} from "@workspace/shared/feedback/report";
import { formatRating } from "@workspace/shared/insight";
import { sum } from "@workspace/shared/utils";
import type { ResultBar } from "@workspace/ui/components/result-bars";

const MIN_SHADE = 0.15;
const SHADE_STEP = 0.65;

const SHORT_QUESTION_NAMES = new Map([
	["satisfaction", "Arrangementet"],
	["impression", "Bedriften"],
	["expectation", "Som forventet"],
	["want_to_work", "Vil jobbe der"],
]);

const FILTER_NAMES = new Map([
	["satisfaction", "Karakter til arrangementet"],
	["want_to_work", "Vil jobbe hos dere"],
]);

export type Segment = { id: string; label: string; count: number; shade: number };
export type ReportRowContent = {
	name: string;
	value: string;
	unit?: string;
	segments: Segment[];
};
export type ReportFilter = AnswerFilter & { label: string };
export type AnswerGroup = { key: string; label: string; answers: ReportTextAnswer[] };

export const isDefaultLabel = ({ key, label }: Pick<ReportQuestion, "key" | "label">) =>
	defaultFeedbackFields.some((field) => field.key === key && field.label === label);

export const getQuestionName = (
	question: Pick<ReportQuestion, "key" | "label">,
	shortNames: ReadonlyMap<string, string>,
) => (isDefaultLabel(question) && shortNames.get(question.key)) || question.label;

const getShade = (rank: number) => Math.max(MIN_SHADE, SHADE_STEP ** rank);

const buildSegments = (buckets: readonly ReportBucket[]): Segment[] =>
	buckets.map(({ value, label, count }, rank) => ({
		id: value,
		label,
		count,
		shade: getShade(rank),
	}));

function buildRatingRow({ buckets, answered }: ReportQuestion) {
	const total = sum(buckets, ({ value, count }) => Number(value) * count);
	return {
		...(answered > 0 ? { value: formatRating(total / answered) } : { value: "0", unit: "svar" }),
		segments: buildSegments(buckets).reverse(),
	};
}

function buildYesNoRow({ buckets, answered }: ReportQuestion) {
	const [yes, no] = buckets;
	return {
		value: String(yes?.count ?? 0),
		unit: `av ${answered}`,
		segments: [
			{ id: "yes", label: yes?.label ?? "", count: yes?.count ?? 0, shade: 1 },
			{ id: "no", label: no?.label ?? "", count: no?.count ?? 0, shade: MIN_SHADE },
		],
	};
}

function formatChannel(channel: string) {
	const isProperNoun = !/^(Venner|Stand|Annet)/.test(channel);
	return `Via ${isProperNoun ? channel : channel.charAt(0).toLowerCase() + channel.slice(1)}`;
}

function buildOptionsRow(question: ReportQuestion) {
	const { key, label, buckets, answered } = question;
	const ranked = [...buckets].sort((a, b) => b.count - a.count);
	const [top] = ranked;
	const isChannelQuestion =
		key === channelQuestionKey && isDefaultLabel(question) && top !== undefined && top.count > 0;
	return {
		name: isChannelQuestion ? formatChannel(top.label) : label,
		value: String(top?.count ?? 0),
		unit: `av ${answered}`,
		segments: buildSegments(ranked),
	};
}

export function buildQuestionRow(question: ReportQuestion): ReportRowContent {
	const name = getQuestionName(question, SHORT_QUESTION_NAMES);
	if (question.type === "rating") return { name, ...buildRatingRow(question) };
	if (question.type === "yesNo") return { name, ...buildYesNoRow(question) };
	return buildOptionsRow(question);
}

export function buildQuestionResults({ buckets, answered }: ReportQuestion): ResultBar[] {
	return buckets.map(({ value, label, count }) => ({
		id: value,
		label,
		value: String(count),
		share: count / Math.max(answered, 1),
	}));
}

export const buildCountResults = (rows: readonly { label: string; count: number }[]): ResultBar[] => {
	const largest = Math.max(1, ...rows.map(({ count }) => count));
	return rows.map(({ label, count }) => ({ label, value: String(count), share: count / largest }));
};

export function summarizeStudies(registrants: RegistrantStatistics) {
	const { degrees, programs } = countRegistrants(registrants);
	const ranked = degrees
		.map(({ degree, count }) => ({ value: degree, label: getDegreeName(degree), count }))
		.sort((a, b) => b.count - a.count);
	const [top] = ranked;
	if (!top) return null;
	return {
		row: {
			name: top.label,
			value: String(top.count),
			unit: `av ${sum(ranked, ({ count }) => count)}`,
			segments: buildSegments(ranked),
		} satisfies ReportRowContent,
		degrees: buildCountResults(ranked),
		programs: buildCountResults(programs.map(({ program, count }) => ({ label: program, count }))),
	};
}

export function groupAnswers(
	questions: readonly ReportQuestion[],
	answers: readonly ReportTextAnswer[],
): AnswerGroup[] {
	return questions
		.filter(({ type, allowOther }) => type === "text" || allowOther)
		.map(({ key, label, type }) => ({
			key,
			label: type === "text" ? label : `${label} Annet`,
			answers: answers.filter(({ fieldKey }) => fieldKey === key),
		}))
		.filter((group) => group.answers.length > 0);
}

export function labelFilters(
	filters: readonly AnswerFilter[],
	questions: readonly ReportQuestion[],
): ReportFilter[] {
	return filters.flatMap((filter) => {
		const question = questions.find(({ key }) => key === filter.questionKey);
		if (!question) return [];
		return [{ ...filter, label: getQuestionName(question, FILTER_NAMES) }];
	});
}
