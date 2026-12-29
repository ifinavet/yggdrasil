import { type InsightSemester, semesterName } from "@workspace/shared/insight";
import { TERM_BY_SEMESTER } from "@workspace/shared/time";
import { matchesSearch } from "@workspace/shared/utils";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { ActionCtx } from "../../functions";
import { defineLookup, type Lookup, semesterInput } from "./define";

const MAX_MATCHED_EVENTS = 10;

const PERIODS = { draft: "ikke åpnet", open: "åpen", closed: "stengt" };

export const events: Lookup = defineLookup({
	description:
		"Hent arrangementene i ett semester, også tidligere og kommende, med sted, hovedansvarlig, når påmeldingen åpner, og antall påmeldte, plasser og venteliste. Er published false, er arrangementet et utkast.",
	input: semesterInput,
	find: async (ctx, wanted) => ({
		title: `Arrangementer ${semesterName(wanted)}`,
		path: "/events",
		data: (await ctx.runQuery(api.events.queries.getAll, wanted)).map((event) =>
			pick(event, [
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
		),
	}),
});

export const eventFeedback: Lookup = defineLookup({
	description:
		"Hent hva studentene svarte i tilbakemeldingene på et arrangement, som antall per svar.",
	input: semesterInput.extend({
		about: z.string().min(1).max(100).describe("Ord fra tittelen, eller bedriftens navn."),
	}),
	find: async (ctx, { about, ...wanted }) => {
		const all = await ctx.runQuery(api.events.queries.getAll, wanted);
		const matches = all
			.filter(({ title, companyName }) => matchesSearch([title, companyName], about))
			.slice(0, MAX_MATCHED_EVENTS);
		const found = await Promise.all(
			matches.map(async ({ _id: eventId, title, companyName, eventStart }) => {
				const result = await ctx.runQuery(api.feedback.reports.queries.getEventReport, { eventId });
				if (!result?.enabled || !result.report || result.report.status === "building") return [];
				const { questions, totalResponses } = result.report;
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
					},
				};
			}),
		);
		return found.flat();
	},
});

async function getPlan(ctx: ActionCtx, { semester: season, year }: InsightSemester) {
	const semesters = await ctx.runQuery(api.semesterPlanning.semesters.queries.list, {});
	const found = semesters.find((row) => row.year === year && row.term === TERM_BY_SEMESTER[season]);
	if (!found) return null;
	const semesterId = found._id;
	const [plan, planned] = await Promise.all([
		ctx.runQuery(api.semesterPlanning.semesters.queries.get, { semesterId }),
		ctx.runQuery(api.semesterPlanning.planEvents.queries.listForSemester, { semesterId }),
	]);
	return {
		applicationPeriod: PERIODS[plan.semester.status],
		...pick(plan.semester, ["applicationDeadline", "planFinalizedAt"]),
		dates: plan.dates.map((row) => pick(row, ["date", "closedLabel"])),
		events: planned.map((row) => pick(row, ["date", "title", "companyName", "published"])),
	};
}

export const semesterPlan: Lookup = defineLookup({
	description:
		"Hent semesterplanen for ett semester: søknadsfristen for bedrifter, datoer for arrangementer, og arrangementene i planen. En dato med closedLabel er stengt, de andre er åpne for bedrifter.",
	input: semesterInput,
	find: async (ctx, wanted) => {
		const data = await getPlan(ctx, wanted);
		return data
			? { title: `Semesterplan ${semesterName(wanted)}`, path: "/semesterplan", data }
			: [];
	},
});
