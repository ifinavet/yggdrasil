export const REPORT_TOPICS = {
	students: "Hvem meldte seg på?",
	ratings: "Hva syntes de?",
	choices: "Hva svarte de ellers?",
	comments: "Hva sa de?",
} as const;

export type ReportTopic = keyof typeof REPORT_TOPICS;

export const parseReportTopic = (value: string | null): ReportTopic | null =>
	value !== null && Object.hasOwn(REPORT_TOPICS, value) ? (value as ReportTopic) : null;
