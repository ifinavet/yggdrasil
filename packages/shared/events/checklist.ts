import {
	DAY_MS,
	EVENT_PLANNING,
	getEventPlanningTime,
	getFeedbackOpening,
	getFeedbackRoundTime,
} from "../time";
import { formatList } from "../utils/list";

/** Array order controls the checklist; IDs keep completion stable when steps move. */
export const EVENT_CHECKLIST = [
	{
		id: "planning",
		label: "Planlegging",
		steps: [
			{ id: "company-contact", label: "Kontakt bedriften" },
			{ id: "room", label: "Bekreft rom eller restaurant" },
			{ id: "format", label: "Avklar format, kapasitet og servering" },
		],
	},
	{
		id: "registration",
		label: "Påmelding",
		steps: [
			{ id: "description", label: "Avklar tittel, teaser og beskrivelse" },
			{
				id: "promotion",
				label: "Avklar promotering med PR-ansvarlig og sjekk Innsikt for prognosen",
			},
			{ id: "helpers", label: "Bekreft medhjelperne" },
		],
	},
	{
		id: "preparation",
		label: "Forberedelser",
		steps: [
			{ id: "food", label: "Bekreft matbestilling" },
			{ id: "practical", label: "Avklar praktisk informasjon med bedriften" },
			{ id: "supplies", label: "Merch, vann og kaffe" },
		],
	},
	{
		id: "event",
		label: "Arrangementsdag",
		steps: [
			{ id: "welcome", label: "Ta imot bedriften" },
			{ id: "attendance", label: "Registrer oppmøte" },
			{ id: "feedback-reminder", label: "Minn deltakerne om tilbakemeldinger" },
		],
	},
	{
		id: "followup",
		label: "Etterarbeid",
		steps: [
			{ id: "expenses", label: "Send inn eventuelle utlegg" },
			{ id: "company-followup", label: "Følg opp bedriften" },
		],
	},
] as const;

export type ChecklistPhase = (typeof EVENT_CHECKLIST)[number]["id"];
export type ChecklistStep = (typeof EVENT_CHECKLIST)[number]["steps"][number]["id"];

export function formatHelperConfirmation(names: readonly string[]): string {
	if (names.length === 0) return "Velg medhjelpere";
	return `Bekreft at ${formatList(names)} ${names.length === 1 ? "skal være medhjelper" : "skal være medhjelpere"}`;
}

export const EVENT_TEXT_PLACEHOLDER = "TBD";

export function isEventTextComplete(event: {
	title: string;
	teaser: string;
	description: string;
}): boolean {
	return [event.title, event.teaser, event.description].every(hasEventText);
}

export function hasEventText(value: string): boolean {
	let insideTag = false;
	let text = "";
	for (const char of value.replaceAll("&nbsp;", " ")) {
		if (char === "<") insideTag = true;
		else if (char === ">" && insideTag) insideTag = false;
		else if (!insideTag) text += char;
	}
	text = text.trim();
	return (
		text.length > 0 &&
		!text.toUpperCase().includes(EVENT_TEXT_PLACEHOLDER) &&
		text.toLowerCase() !== "mer info kommer"
	);
}

export function getCompletedSteps(event: {
	title: string;
	teaser: string;
	description: string;
	completedChecklistSteps?: readonly string[];
}): Set<string> {
	const completed = new Set(event.completedChecklistSteps);
	if (isEventTextComplete(event)) completed.add("description");
	else completed.delete("description");
	return completed;
}

export function getPhaseDueDates(event: {
	eventStart: number;
	registrationOpens: number;
}): Record<ChecklistPhase, number> {
	return {
		planning: getEventPlanningTime(event.eventStart, EVENT_PLANNING.planningDaysBefore),
		registration: event.registrationOpens,
		preparation: event.eventStart - 2 * DAY_MS,
		event: event.eventStart,
		followup: getFeedbackRoundTime(getFeedbackOpening(event.eventStart), 14),
	};
}
