import { formatInsightSemester } from "@workspace/shared/insight";
import { sum } from "@workspace/shared/utils";
import { pick } from "convex-helpers";
import { api } from "../../_generated/api";
import { MIN_GROUP_FOR_ANONYMITY } from "../../lib/anonymity";
import { type EventVisits, loadEventVisits } from "../traffic";
import { defineLookup, type Lookup, semesterInput } from "./define";

const OTHER_SOURCES = "Andre";

function groupSources(rows: readonly EventVisits[]) {
	const visitsBySource = new Map<string, number>();
	for (const { source, visits } of rows)
		visitsBySource.set(source, (visitsBySource.get(source) ?? 0) + visits);
	const sources = [...visitsBySource].sort(([, a], [, b]) => b - a);
	const large = sources.filter(([, visits]) => visits >= MIN_GROUP_FOR_ANONYMITY);
	const smallSourceVisits =
		sum(sources, ([, visits]) => visits) - sum(large, ([, visits]) => visits);
	return Object.fromEntries(
		smallSourceVisits > 0 ? [...large, [OTHER_SOURCES, smallSourceVisits]] : large,
	);
}

export const eventTraffic: Lookup = defineLookup({
	description:
		"Hent hvor mange besøk siden til hvert publiserte arrangement i ett semester har hatt på ifinavet.no, hvor besøkene kom fra, og antall påmeldte, plasser og venteliste. Bruk den når noen lurer på hvorfor få eller mange meldte seg på, eller om folk fant arrangementet.",
	rules: [
		"visits er besøk, og sources er hvor de kom fra. Sammenlign med de andre arrangementene i semesteret. Et besøk er én økt, ikke én person, og interne er med i tallene. Mangler visits, er tallet ukjent, ikke null.",
	],
	input: semesterInput,
	find: async (ctx, wanted) => {
		const semesterEvents = await ctx.runQuery(api.events.queries.getAll, wanted);
		const events = semesterEvents.filter(
			({ published, importedTurnout }) => published && importedTurnout === null,
		);
		if (events.length === 0) return [];
		const visits = await loadEventVisits(events);
		if (!visits) return "Besøkstallene er ikke koblet til. Si at de ikke kunne hentes.";
		return {
			title: `Besøk på arrangementene ${formatInsightSemester(wanted).toLowerCase()}`,
			path: "/events",
			data: events.map((event) => {
				const rows = visits.filter(({ eventId }) => eventId === event._id);
				return {
					...pick(event, ["title", "companyName", "eventStart", "registrationOpens"]),
					...(event.externalEvent
						? { externalEvent: true }
						: pick(event, ["registeredCount", "participationLimit", "waitlistCount"])),
					...(rows.length > 0 && {
						visits: sum(rows, (row) => row.visits),
						sources: groupSources(rows),
					}),
				};
			}),
		};
	},
});
