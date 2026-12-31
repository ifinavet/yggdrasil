"use node";

import { render, toPlainText } from "@react-email/render";
import AdmissionsCancellationEmail from "@workspace/emails/admissions-cancellation-email";
import AdmissionsInterviewEmail from "@workspace/emails/admissions-interview-email";
import AdmissionsOfferEmail from "@workspace/emails/admissions-offer-email";
import AdmissionsRejectionEmail from "@workspace/emails/admissions-rejection-email";
import WorkspaceWelcomeEmail from "@workspace/emails/workspace-welcome-email";
import { buildInterviewCalendarUrl } from "@workspace/shared/admissions";
import { getHuginUrl } from "@workspace/shared/constants/hugin-url";
import { formatOsloDate } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import type { Doc } from "../../_generated/dataModel";

type Message = {
	kind: "decision" | "welcome" | "invite" | "room" | "move" | "reminder" | "cancel";
	applicantName: string;
	application: Pick<
		Doc<"admissionApplications">,
		"decision" | "reviewedWorkspaceEmail" | "offerDeadline"
	> & { reviewedGroup?: string };
	periodTitle: string;
	interview?: { startAt: number; endAt: number; room: string } | null;
};
export function formatInterviewTime(startAt: number) {
	return formatOsloDate(startAt, "EEEE d. MMMM yyyy, HH:mm");
}
function buildLetter({ kind, applicantName, application, periodTitle, interview }: Message) {
	const props = { firstName: applicantName.trim().split(/\s+/)[0] ?? "", periodTitle };
	const url = `${getHuginUrl()}/admissions`;
	if (kind === "welcome") {
		if (!application.reviewedWorkspaceEmail || application.decision !== "accepted")
			throw new ConvexError("Mangler godkjent Navet-adresse.");
		return {
			subject: "Velkommen til Navet",
			template: WorkspaceWelcomeEmail({
				firstName: props.firstName,
				workspaceEmail: application.reviewedWorkspaceEmail,
				temporaryPassword: "Skjult passord",
				slackInviteLink: "https://example.invalid/slack",
			}),
		};
	}
	if (kind === "decision") {
		if (application.decision === "accepted")
			return {
				subject: `Gratulerer! Tilbud om plass i Navet, ${periodTitle} 🎉`,
				template: AdmissionsOfferEmail({
					...props,
					group: application.reviewedGroup,
					responseUrl: url,
					deadline: application.offerDeadline
						? formatInterviewTime(application.offerDeadline)
						: undefined,
				}),
			};
		if (application.decision === "rejected")
			return {
				subject: `Svar på søknaden til ${periodTitle}`,
				template: AdmissionsRejectionEmail(props),
			};
		throw new ConvexError("Søknaden mangler et endelig svar.");
	}
	if (!interview) throw new ConvexError("Fant ikke intervjuet.");
	const details = {
		...props,
		room: interview.room,
		interviewTime: formatInterviewTime(interview.startAt),
		applicationUrl: url,
		calendarUrl: buildInterviewCalendarUrl(interview),
	};
	if (kind === "cancel")
		return {
			subject: `Intervjuet er avlyst, ${periodTitle}`,
			template: AdmissionsCancellationEmail(details),
		};
	const subjects = {
		invite: `Intervju for ${periodTitle}`,
		room: `Nytt intervjurom, ${periodTitle}`,
		move: `Ny intervjutid, ${periodTitle}`,
		reminder: `Påminnelse om intervju, ${periodTitle}`,
	};
	return {
		subject: subjects[kind],
		template: AdmissionsInterviewEmail({
			...details,
			changed: kind === "move" || kind === "room",
			roomChangedOnly: kind === "room",
			reminder: kind === "reminder",
		}),
	};
}
export async function renderMessage(input: Message) {
	const { subject, template } = buildLetter(input);
	const html = await render(template);
	return { subject, html, text: toPlainText(html) };
}
