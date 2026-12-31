import { escapeSlack } from "@workspace/shared/slack/alerts";
import {
	DATE_PATTERNS,
	EVENT_PLANNING,
	formatOsloDate,
	getEventPlanningTime,
	getFeedbackOpening,
	getFeedbackRoundTime,
	REMINDER_DAYS,
} from "@workspace/shared/time";
import type { Doc } from "../../_generated/dataModel";
import { getBifrostOrigin } from "../../lib/origins";
import type { getOrganizers } from "../queries";
import { REVIEWED_REMINDER_KIND } from "../reminders/schedule";

export function buildEventUrl(event: Pick<Doc<"events">, "_id">) {
	return `${getBifrostOrigin()}/events/${event._id}`;
}
const ACTION_NOTICES = [
	"welcome:",
	"missing-slack:",
	"planning:ready:",
	"planning:review:",
	"planning:publish-error:",
	"planning:email-error:",
];
export function isActionNotice(key: string) {
	return ACTION_NOTICES.some((prefix) => key.startsWith(prefix));
}
export function formatOrganizerNames(
	organizers: { name: string; slackUserId?: string }[],
	hasMention: boolean,
) {
	return organizers.map(({ name, slackUserId }) =>
		hasMention && slackUserId ? `<@${slackUserId}>` : escapeSlack(name),
	);
}
export function formatEventMessage(
	event: Doc<"events">,
	organizers: Awaited<ReturnType<typeof getOrganizers>>,
	text: string,
	hasMention: boolean,
	isScolding = false,
) {
	const names = formatOrganizerNames(organizers, hasMention).join(" og ") || "folkens";
	return [
		isScolding ? `Ey! ${names}` : `Halla ${names}!`,
		`*${escapeSlack(event.title)}*, ${formatOsloDate(event.eventStart, DATE_PATTERNS.shortDateWithYear)}.`,
		text,
		`<${buildEventUrl(event)}|Åpne arrangementet i Bifrost>`,
	].join("\n");
}

function listParticipantReminders(event: Doc<"events">, now: number) {
	if (!event.published) return [];
	const reviewNoticeAt = getEventPlanningTime(
		event.eventStart,
		EVENT_PLANNING.reminderReviewDaysBefore,
	);
	return reviewNoticeAt > now
		? [
				`• Sier fra her ${formatOsloDate(reviewNoticeAt, DATE_PATTERNS.dateTime)} når påminnelsesmailen til de påmeldte er klar til gjennomgang.`,
			]
		: [];
}

function listUpcomingAutomations(event: Doc<"events">, now: number, campaignOpensAt?: number) {
	const formatDateTime = (at: number) => formatOsloDate(at, DATE_PATTERNS.dateTime);
	const automatic: string[] = [];
	if (event.published && event.registrationOpens > now)
		automatic.push(
			`• Åpner påmeldingen ${formatDateTime(event.registrationOpens)} og sier fra her.`,
		);
	if (!event.feedbackEnabled)
		automatic.push(
			"• Automatisk innsamling av tilbakemeldinger er slått av for dette arrangementet.",
		);
	automatic.push(...listParticipantReminders(event, now));
	if (event.feedbackEnabled) {
		const opensAt = campaignOpensAt ?? getFeedbackOpening(event.eventStart);
		if (opensAt > now)
			automatic.push(
				`• Sender tilbakemeldingsskjemaet til dem dere registrerer som møtt, ${formatDateTime(opensAt)}.`,
			);
		const reminders = REMINDER_DAYS.map((days) => getFeedbackRoundTime(opensAt, days)).filter(
			(at) => at > now,
		);
		if (reminders.length)
			automatic.push(
				`• Minner dem som ikke har svart på skjemaet: ${reminders.map(formatDateTime).join("; ")}.`,
			);
		automatic.push(
			"• Lager tilbakemeldingsrapporten når innsamlingen stenger. Jeg sender den til bedriften etter at dere har sett gjennom og godkjent den.",
		);
	}
	automatic.push(
		"• Sier fra her når arrangementet blir fullt eller mange melder seg av på kort tid.",
	);
	return automatic;
}

export function formatWelcomeMessage(event: Doc<"events">, now: number, campaignOpensAt?: number) {
	const formatDateTime = (at: number) => formatOsloDate(at, DATE_PATTERNS.dateTime);
	const automatic = listUpcomingAutomations(event, now, campaignOpensAt);
	const contactAt = getEventPlanningTime(event.eventStart, EVENT_PLANNING.channelDaysBefore);
	const contact =
		contactAt > now
			? `Klargjør første kontakt med bedriften ${formatDateTime(contactAt)}`
			: "Klargjør første kontakt med bedriften hvis dere ikke allerede har gjort det";
	return [
		"Så hyggelig at dere skal arrangere! 👋 Her er planen videre. Kanalen deles med de andre arrangementene med samme bedrift dette semesteret.",
		"",
		"*Dette gjør jeg*",
		...automatic,
		"",
		"*Dette gjør dere*",
		`• ${contact}. <${buildEventUrl(event)}?planning=prepare|Se over og send invitasjonen i Bifrost>.`,
		"• Avklar rom, mat og praktisk opplegg med bedriften, og fordel oppgavene mellom dere.",
		"• Legg inn tilleggsinformasjon og send påminnelsesmailen til de påmeldte i Bifrost.",
		"• Registrer oppmøte i Bifrost på arrangementsdagen.",
		...(getEventPlanningTime(event.eventStart, EVENT_PLANNING.practicalDaysBefore) > now
			? [
					`• Jeg minner hovedansvarlige på det dere skal ta med ${formatDateTime(getEventPlanningTime(event.eventStart, EVENT_PLANNING.practicalDaysBefore))}.`,
				]
			: []),
		`• Send inn utlegg og kvitteringer etter arrangementet. Jeg minner hovedansvarlige på dette ${formatDateTime(getEventPlanningTime(event.eventStart, -EVENT_PLANNING.expensesDaysAfter))}.`,
		...(event.feedbackEnabled
			? ["• Se gjennom og godkjenn rapporten når jeg sier fra at den er klar."]
			: []),
	].join("\n");
}

export const registrationFullText = "Alle plassene er tatt! 🎉 Arrangementet er nå fullt.";
export const reportSentText =
	"Nå har jeg sendt tilbakemeldingsrapporten til bedriften. Takk for innsatsen! 🙌";
export function formatReminderSentText(kind: string) {
	return kind === REVIEWED_REMINDER_KIND
		? "Jeg har begynt å sende påminnelsesmailen til dem som er påmeldt arrangementet. ✉️"
		: "Jeg har begynt å sende en påminnelse på e-post til dem som er påmeldt arrangementet. ✉️";
}
export const reminderReviewText =
	"Påminnelsesmailen til de påmeldte er klar til gjennomgang. ✉️ Legg inn tilleggsinformasjon, for eksempel om de må ta med PC eller laste ned noe, og send den fra Bifrost.";
export const reminderNagText =
	"Påminnelsesmailen er fortsatt ikke sendt. Legg inn tilleggsinformasjon og send den fra Bifrost, ellers får de påmeldte ingen påminnelse.";
export function formatFeedbackSentText(round: number) {
	return round === 0
		? "Jeg har begynt å sende ut tilbakemeldingsskjemaet til deltakerne som møtte. ✉️"
		: `Jeg har begynt å sende påminnelse ${(REMINDER_DAYS as readonly number[]).indexOf(round) + 1} om tilbakemeldingsskjemaet til dem som ikke har svart ennå. ✉️`;
}
export function formatReportReadyText(totalResponses: number) {
	return totalResponses > 0
		? "Tilbakemeldingsrapporten er klar! 📊 Se gjennom svarene og godkjenn rapporten i Bifrost, så sender jeg den til bedriften."
		: "Tilbakemeldingsperioden er ferdig. Ingen svarte denne gangen, så det er ingen rapport å sende til bedriften.";
}
export function formatReportReadyMessage(event: Pick<Doc<"events">, "_id" | "title">) {
	return [
		"📊 *Feedbackrapporten er klar til gjennomgang*",
		`*Arrangement:* ${escapeSlack(event.title)}`,
		`<${buildEventUrl(event)}/report|Åpne rapporten>`,
	].join("\n");
}
export function formatUnsentReportText(
	event: Doc<"events">,
	report: Doc<"feedbackReports">,
	organizers: { name: string; slackUserId?: string }[],
) {
	return [
		"📝 *Rapporten er ikke sendt*",
		`Rapporten for *${escapeSlack(event.title)}* med ${escapeSlack(report.companyName)} har ventet på godkjenning siden ${formatOsloDate(report.readyAt ?? report._creationTime, DATE_PATTERNS.shortDateWithYear)}.`,
		...(organizers.length > 0
			? [`🙋 Hovedansvarlig: ${formatOrganizerNames(organizers, true).join(", ")}`]
			: []),
		`👉 <${buildEventUrl(event)}/report|Se gjennom rapporten>`,
	].join("\n");
}
export function formatAlertSentence(summary: string, detail?: string) {
	return [`${escapeSlack(summary)}.`, ...(detail ? [escapeSlack(detail)] : [])].join(" ");
}
export function formatUnregisterWaveText(summary: string, detail?: string) {
	return `Jeg la merke til mange avmeldinger på kort tid. ${formatAlertSentence(summary, detail)}`;
}
