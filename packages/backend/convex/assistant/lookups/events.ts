import {
	formatInsightSemester,
	hasFillLog,
	hasUnregistrationLog,
	type InsightEvent,
} from "@workspace/shared/insight";
import { getHourStart } from "@workspace/shared/time";
import { matchesSearch } from "@workspace/shared/utils";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api, internal } from "../../_generated/api";
import { eventSearchInput } from "../eventSearch";
import { ARCHIVE_ORIGIN, defineLookup, type Lookup, semesterInput } from "./define";

const MAX_MATCHED_EVENTS = 10;
const MAX_WRITTEN_ANSWERS = 30;

function getAttendanceResult(event: InsightEvent) {
	if (!event.turnoutKnown) return "ikke ført";
	return {
		attended: event.showedUp,
		noShows: event.fullyRecorded ? event.noShows : undefined,
	};
}

const getEventResults = (event: InsightEvent) => ({
	registeredCount: event.registered,
	attendance: getAttendanceResult(event),
	lateCancellations: hasUnregistrationLog(event) ? event.lateUnregistrations : undefined,
	filledAt: hasFillLog(event) ? (event.filledAt ?? "aldri") : undefined,
	...(event.isArchived && {
		registeredCount: event.registered || undefined,
		participationLimit: event.limit || undefined,
		waitlistCount: undefined,
	}),
});

export const events: Lookup = defineLookup({
	description: `Hent arrangementene i ett semester, også tidligere og kommende, med sted, hovedansvarlig, når påmeldingen åpner, og antall påmeldte, plasser og venteliste. Er published false, er arrangementet et utkast. Holdte arrangementer har også oppmøte, avmeldinger det siste døgnet (lateCancellations) og når det ble fullt (filledAt). Mangler et av feltene, er tallet ukjent, ikke null. ${ARCHIVE_ORIGIN}`,
	input: semesterInput,
	find: async (ctx, wanted) => {
		const [semesterEvents, heldEvents] = await Promise.all([
			ctx.runQuery(api.events.queries.getAll, wanted),
			ctx.runQuery(api.engagement.insight.events, { now: getHourStart(Date.now()) }),
		]);
		const resultsById = new Map(heldEvents.map((event) => [event.id, getEventResults(event)]));
		return {
			title: `Arrangementer ${formatInsightSemester(wanted)}`,
			path: "/events",
			data: semesterEvents.map((event) => ({
				...pick(event, [
					"title",
					"companyName",
					"eventStart",
					"location",
					"externalEvent",
					"registeredCount",
					"participationLimit",
					"waitlistCount",
					"registrationOpens",
					"leadName",
					"published",
				]),
				...resultsById.get(event._id),
			})),
		};
	},
});

export const eventDetails: Lookup = defineLookup({
	description:
		"Hent alt om ett arrangement fra de siste to månedene eller fremover: tekstene, språk, mat, produkt, alle arrangørene, den ekstra teksten i påminnelsen til de påmeldte, skjemaet til bedriften med svarene deres, e-poster som ikke kom frem, og om rapporten er sendt til bedriften. Bruk den før du endrer eller skriver tekst til et arrangement. I companyAnswers er company bedriften og unsure ikke avklart.",
	input: z.object({
		event: eventSearchInput,
		eventDate: z.iso
			.date()
			.optional()
			.describe("Datoen som ÅÅÅÅ-MM-DD. Bruk den når flere passer."),
	}),
	find: async (ctx, target) => {
		const { total, events } = await ctx.runQuery(internal.assistant.eventDetails.search, target);
		return events.map(({ eventId, title, details }) => ({
			title,
			path: `/events/${eventId}`,
			data: { ...details, totalEvents: total > events.length ? total : undefined },
		}));
	},
});

export const eventFeedback: Lookup = defineLookup({
	description:
		"Hent hva studentene svarte i tilbakemeldingene på et arrangement, som antall per svar. written er det studentene skrev med egne ord, uten navn, i tilfeldig rekkefølge, og leftOut er hvor mange svar som ikke er med, eller ukjent når det er flere enn boten kan telle. Fritekstsvar på spørsmål noen har lagt til i skjemaet selv, er ikke med. Er written en setning, er svarene utelatt av den grunnen.",
	input: semesterInput.extend({
		about: z.string().min(1).max(100).describe("Ord fra tittelen, eller bedriftens navn."),
	}),
	find: async (ctx, { about, ...wanted }) => {
		const all = await ctx.runQuery(api.events.queries.getAll, wanted);
		const matches = all
			.filter(({ title, companyName }) => matchesSearch([title, companyName], about))
			.slice(0, MAX_MATCHED_EVENTS);
		const results = await Promise.all(
			matches.map(async (event) => {
				const result = await ctx.runQuery(api.feedback.reports.queries.getEventReport, {
					eventId: event._id,
				});
				if (!result?.enabled || !result.report || result.report.status === "building") return [];
				return { event, report: result.report };
			}),
		);
		const finishedReports = results.flat();
		return await Promise.all(
			finishedReports.map(async ({ event, report }) => {
				const { _id: eventId, title, companyName, eventStart } = event;
				const { _id: reportId, questions, totalResponses } = report;
				return {
					title: `Tilbakemeldinger på ${title}`,
					path: `/events/${eventId}/report`,
					data: {
						companyName,
						eventStart,
						totalResponses,
						questions: questions
							.filter(({ buckets }) => buckets.length > 0)
							.map(({ label, buckets }) => ({
								question: label,
								answers: buckets.map((bucket) => pick(bucket, ["label", "count"])),
							})),
						written: await ctx.runQuery(internal.assistant.writtenAnswers.list, {
							reportId,
							limit: Math.floor(MAX_WRITTEN_ANSWERS / finishedReports.length),
						}),
					},
				};
			}),
		);
	},
});

export const eventTasks: Lookup = defineLookup({
	description:
		"Hent hva som er gjort og hva som gjenstår for et arrangement, med frister, og om tilbakemeldingsskjemaet er slått på. Uten event får du arrangementene brukeren selv er ansvarlig eller medhjelper for.",
	input: z.object({ event: eventSearchInput.optional() }),
	find: async (ctx, { event }) => {
		const { total, events } = await ctx.runQuery(internal.assistant.eventTasks.list, { event });
		return events.map(({ eventId, title, ...tasks }) => ({
			title,
			path: `/events/${eventId}`,
			data: { ...tasks, totalEvents: total > events.length ? total : undefined },
		}));
	},
});
