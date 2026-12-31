import { type CompanyReportData, isCompanyQuestion } from "@workspace/shared/feedback/report";
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import { shuffleAnswers } from "./helpers";
import { buildSegmentation } from "./segmentation";

const MAX_RESPONSES = 1000;
const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

// Only this explicit projection reaches companies. Contact, participant, response and moderation data stay internal.
export async function loadCompanyReport(
	ctx: QueryCtx,
	report: Doc<"feedbackReports">,
): Promise<CompanyReportData> {
	const [storedAnswers, responses, companyLogoUrl] = await Promise.all([
		ctx.db
			.query("feedbackReportAnswers")
			.withIndex("by_reportId", (index) => index.eq("reportId", report._id))
			.collect(),
		ctx.db
			.query("formResponses")
			.withIndex("by_campaignId", (index) => index.eq("campaignId", report.campaignId))
			.paginate({
				cursor: null,
				numItems: MAX_RESPONSES,
				maximumBytesRead: MAX_RESPONSE_BYTES,
			}),
		report.companyLogoId ? ctx.storage.getUrl(report.companyLogoId) : null,
	]);
	const textAnswers = await shuffleAnswers(
		storedAnswers.filter(({ fieldKey, visible }) => visible && isCompanyQuestion(fieldKey)),
	);
	const questions = report.questions
		.filter(({ key }) => isCompanyQuestion(key))
		.map((question) =>
			question.type === "text"
				? {
						...question,
						answered: textAnswers.filter(({ fieldKey }) => fieldKey === question.key).length,
					}
				: question,
		);
	const { filters, filterValuesByAnswer } = buildSegmentation(
		questions,
		storedAnswers,
		new Map(responses.page.map(({ _id, data }) => [_id, data])),
	);
	return {
		report: {
			eventTitle: report.eventTitle,
			eventStart: report.eventStart,
			companyName: report.companyName,
			companyLogoUrl,
			totalResponses: report.totalResponses,
			questions,
			registrants: report.registrants,
		},
		answers: textAnswers.map(({ _id, fieldKey, text }, index) => ({
			id: String(index),
			fieldKey,
			text,
			visible: true,
			filterValues: filterValuesByAnswer.get(_id),
		})),
		filters,
	};
}
