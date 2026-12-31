import { ANSWER_FILTER_IDS, type FilterValues } from "@workspace/shared/feedback/report";

export const REPORT_TOPICS = {
	students: "Hvem meldte seg på?",
	ratings: "Hva syntes de?",
	choices: "Hva svarte de ellers?",
	comments: "Hva sa de?",
} as const;

export type ReportTopic = keyof typeof REPORT_TOPICS;
export type ReportView = Readonly<{ topic: ReportTopic | null; filterValues: FilterValues }>;

export const CLOSED_VIEW: ReportView = { topic: null, filterValues: {} };

const isReportTopic = (value: string | null): value is ReportTopic =>
	value !== null && Object.hasOwn(REPORT_TOPICS, value);

export function parseReportView(params: Pick<URLSearchParams, "get">): ReportView {
	const topic = params.get("topic");
	if (!isReportTopic(topic)) return CLOSED_VIEW;
	const filterValues = ANSWER_FILTER_IDS.flatMap((id) => {
		const value = params.get(id);
		return value ? [[id, value]] : [];
	});
	return { topic, filterValues: Object.fromEntries(filterValues) };
}

export function formatReportView({ topic, filterValues }: ReportView) {
	return topic ? `?${new URLSearchParams({ topic, ...filterValues })}` : "";
}
