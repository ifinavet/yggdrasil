"use node";

import { render } from "@react-email/render";
import FeedbackEmail from "@workspace/emails/feedback-email";
import FeedbackReportEmail from "@workspace/emails/feedback-report-email";
import { buildUtmParams, UTM_CAMPAIGN, UTM_MEDIUM, UTM_SOURCE } from "@workspace/shared/constants";
import { DATE_PATTERNS, formatOsloDate } from "@workspace/shared/time";
import type { Infer } from "convex/values";
import { buildTokenUrl, generateLinkToken } from "../../lib/tokens";
import { buildReportSubject } from "../reports/messages";
import type { FeedbackEmailContext } from "./emailContext";
import { deliveryArgs } from "./messages";

type FeedbackRound = Infer<typeof deliveryArgs.round>;

function formatSubjectPrefix(round: FeedbackRound, firstName: string) {
	const rounds = deliveryArgs.round.members;
	const index = rounds.findIndex(({ value }) => value === round);
	if (index === 0) return "Tilbakemelding";
	if (index === rounds.length - 1)
		return firstName ? `Siste påminnelse, ${firstName}` : "Siste påminnelse";
	return firstName
		? `${firstName}, vi mangler tilbakemeldingen din`
		: "Vi mangler tilbakemeldingen din";
}

export async function buildFeedbackEmail(
	{ title, firstName, companyName, signature }: FeedbackEmailContext,
	round: FeedbackRound,
) {
	const token = generateLinkToken();
	const url = buildTokenUrl(
		"/feedback",
		token,
		buildUtmParams({
			source: UTM_SOURCE.EMAIL,
			medium: UTM_MEDIUM.EMAIL,
			campaign: UTM_CAMPAIGN.FEEDBACK_REMINDER,
			content: `round_${round}`,
		}),
	);
	const reminder = round !== deliveryArgs.round.members[0].value;
	return {
		token,
		url,
		subject: `${formatSubjectPrefix(round, firstName)}: ${title}`,
		html: await render(FeedbackEmail({ firstName, companyName, signature, url, reminder })),
	};
}

export async function buildReportEmail({
	eventTitle,
	eventStart,
	signature,
}: Readonly<{
	eventTitle: string;
	eventStart: number;
	signature: FeedbackEmailContext["signature"];
}>) {
	const token = generateLinkToken();
	const url = buildTokenUrl("/report", token);
	return {
		token,
		url,
		subject: buildReportSubject(eventTitle),
		html: await render(
			FeedbackReportEmail({
				eventDate: formatOsloDate(eventStart, DATE_PATTERNS.dayMonth),
				url,
				signature,
			}),
		),
	};
}
