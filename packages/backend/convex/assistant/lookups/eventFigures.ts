import {
	buildFoodBuckets,
	buildProductBuckets,
	COMPANY_KIND_LABELS,
	collectSemesterStarts,
	formatInsightSemester,
	formatShare,
	getAttendance,
	getCapacity,
	getCompanyKind,
	getDemand,
	getFillTime,
	getSizeBucket,
	getWeekBucket,
	getWeekdayBucket,
	type InsightEvent,
	isSemesterEvent,
	listInsightSemesters,
	SIZE_LABELS,
	WEEK_LABELS,
	WEEKDAY_LABELS,
} from "@workspace/shared/insight";
import { getHourStart, getLatestSemester, isSemesterRunning } from "@workspace/shared/time";
import { z } from "zod";
import { api } from "../../_generated/api";
import { defineLookup, INSIGHT_PATH, INSIGHT_SINCE, type Lookup } from "./define";

const MAX_ROWS = 80;
const MAX_CHOICES = 100;
const DIMENSIONS = [
	"semester",
	"weekday",
	"week",
	"size",
	"product",
	"food",
	"companyKind",
	"company",
] as const;

export const OPPORTUNITY_RULES = `Slik finner du etterspørsel, tapte muligheter og forslag:
- Spør brukeren om etterspørsel, hva Navet går glipp av, eller hvordan Navet kan nå flere studenter eller bedrifter, undersøker du tallene før du svarer. Sammenlign på flere måter med get_event_figures, og kombiner to inndelinger når det kan vise mer enn én. Bruk get_companies når det gjelder bedrifter.
- Innsikt har alt grafer per semester, produkt, ukedag, uke, størrelse og mat hver for seg. Vis heller en sammenheng de ikke viser, i et diagram som viser hovedpoenget ditt.
- En tapt mulighet er venteliste på noen arrangementer og ledige plasser på andre, bedrifter studentene vil til som ikke har søkt, eller tilbud bedrifter takket nei til. Skriv hvor stor den er i tall.
- Gi høyst tre forslag, det viktigste først. Hvert forslag sier hva Navet skal gjøre, og hvilket tall det bygger på. Har tallene ikke grunnlag for et forslag, sier du det i stedet for å gi et generelt råd.
- Tallene viser et mønster, ikke årsaken. Skriv det i én setning, og nevn en annen mulig forklaring når du har sett en i tallene. Skriv hvor mange arrangementer det bygger på når de er få, og foreslå da å prøve det ut før Navet endrer noe fast.`;

type Dimension = (typeof DIMENSIONS)[number];
type Buckets = Readonly<{
	labels: readonly string[];
	bucketIndex: (event: InsightEvent) => number | null;
}>;

const RANKED_DIMENSIONS: ReadonlySet<Dimension> = new Set(["product", "food", "company"]);

const input = z.object({
	groupBy: z
		.array(z.enum(DIMENSIONS))
		.min(1)
		.max(2)
		.refine((dimensions) => new Set(dimensions).size === dimensions.length, "Velg to ulike.")
		.describe(
			"Hva tallene deles etter. Med to får du hver kombinasjon, for eksempel weekday og product.",
		),
	only: z
		.array(
			z.object({
				dimension: z.enum(DIMENSIONS),
				values: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
			}),
		)
		.max(DIMENSIONS.length)
		.optional()
		.describe(
			"Avgrens til noen verdier, for eksempel semester til «Høsten 2026» eller week til «Uke 1 til 5». Utelat den for alt.",
		),
});

type Input = z.infer<typeof input>;

function buildCompanyBuckets(events: readonly InsightEvent[]): Buckets {
	const labels = [...new Set(events.map(({ companyName }) => companyName))].sort((a, b) =>
		a.localeCompare(b, "nb"),
	);
	const indexes = new Map(labels.map((label, index) => [label, index]));
	return { labels, bucketIndex: ({ companyName }) => indexes.get(companyName) ?? null };
}

function buildBuckets(events: readonly InsightEvent[], now: number): Record<Dimension, Buckets> {
	const semesters = listInsightSemesters(now);
	const starts = collectSemesterStarts(events);
	return {
		semester: {
			labels: semesters.map(formatInsightSemester),
			bucketIndex: (event) => semesters.findIndex((semester) => isSemesterEvent(event, semester)),
		},
		weekday: { labels: WEEKDAY_LABELS, bucketIndex: getWeekdayBucket },
		week: { labels: WEEK_LABELS, bucketIndex: (event) => getWeekBucket(event, starts) },
		size: { labels: SIZE_LABELS, bucketIndex: ({ limit }) => getSizeBucket(limit) },
		product: buildProductBuckets(events),
		food: buildFoodBuckets(events),
		companyKind: { labels: COMPANY_KIND_LABELS, bucketIndex: getCompanyKind },
		company: buildCompanyBuckets(events),
	};
}

const roundFigure = (value: number) => Math.round(value * 10) / 10;

function getGroupFigures(events: readonly InsightEvent[]) {
	const { seats, wanted, demand } = getDemand(events);
	const { unused, queue } = getCapacity(events);
	const { rate } = getAttendance(events);
	const { median } = getFillTime(events);
	return {
		events: events.length,
		seats,
		wanted,
		wantedShare: demand === null ? undefined : formatShare(demand),
		wantedPerEvent: roundFigure(wanted / events.length),
		unusedSeats: unused,
		queue,
		fullEvents: events.filter(({ registered, limit }) => registered >= limit).length,
		attendance: rate === null ? "ikke ført" : formatShare(rate),
		medianHoursToFull: median === null ? undefined : roundFigure(median),
	};
}

function selectEvents(
	events: readonly InsightEvent[],
	buckets: Record<Dimension, Buckets>,
	only: NonNullable<Input["only"]>,
) {
	const wantedIndexes = only.map(({ dimension, values }) => {
		const { labels, bucketIndex } = buckets[dimension];
		const indexes = values.map((value) =>
			labels.findIndex((label) => label.toLowerCase() === value.toLowerCase()),
		);
		return { dimension, labels, bucketIndex, indexes };
	});
	const unknown = wantedIndexes.find(({ indexes }) => indexes.includes(-1));
	if (unknown)
		return `Ukjent verdi for ${unknown.dimension}. Velg blant: ${unknown.labels.slice(0, MAX_CHOICES).join(", ")}.`;
	return events.filter((event) =>
		wantedIndexes.every(({ bucketIndex, indexes }) => indexes.includes(bucketIndex(event) ?? -1)),
	);
}

export function buildEventFigures(
	events: readonly InsightEvent[],
	{ groupBy, only = [] }: Input,
	now: number,
) {
	const buckets = buildBuckets(events, now);
	const selectedEvents = selectEvents(events, buckets, only);
	if (typeof selectedEvents === "string") return selectedEvents;

	const groups = new Map<string, { indexes: number[]; events: InsightEvent[] }>();
	for (const event of selectedEvents) {
		const indexes = groupBy.map((dimension) => buckets[dimension].bucketIndex(event) ?? -1);
		if (indexes.includes(-1)) continue;
		const key = indexes.join();
		const group = groups.get(key) ?? { indexes, events: [] };
		group.events.push(event);
		groups.set(key, group);
	}
	const isRanked = groupBy.every((dimension) => RANKED_DIMENSIONS.has(dimension));
	const rows = [...groups.values()]
		.sort(
			(a, b) =>
				(a.indexes[0] ?? 0) - (b.indexes[0] ?? 0) || (a.indexes[1] ?? 0) - (b.indexes[1] ?? 0),
		)
		.map(({ indexes, events: groupEvents }) => ({
			...Object.fromEntries(
				groupBy.map((dimension, position) => [
					dimension,
					buckets[dimension].labels[indexes[position] ?? 0],
				]),
			),
			...getGroupFigures(groupEvents),
		}));
	return isRanked ? rows.sort((a, b) => b.wanted - a.wanted) : rows;
}

export const eventFigures: Lookup = defineLookup({
	description: `Regn ut tall om alle holdte arrangementer siden ${INSIGHT_SINCE}, delt etter det du velger, og finn sammenhenger Innsikt ikke viser ved å kombinere to inndelinger. weekday er ukedag, week er uke i semesteret, size er antall plasser, food er mat, og companyKind er om bedriften har vært her før. wanted er alle som ville være med, altså påmeldte og venteliste. wantedShare er wanted av plassene, og wantedPerEvent er snittet per arrangement. queue er de på venteliste som ikke fikk plass, og unusedSeats er plasser ingen tok. fullEvents er arrangementer der alle plassene var tatt, og medianHoursToFull er timer fra påmeldingen åpnet til halvparten av de fulle var fulle.`,
	input,
	find: async (ctx, choices) => {
		const now = getHourStart(Date.now());
		const rows = buildEventFigures(
			await ctx.runQuery(api.engagement.insight.events, { now }),
			choices,
			now,
		);
		if (typeof rows === "string") return rows;
		if (rows.length === 0) return [];
		return {
			title: "Arrangementer i Innsikt",
			path: INSIGHT_PATH,
			data: [
				{
					groups: rows.length,
					shown: Math.min(rows.length, MAX_ROWS),
					unfinishedSemester: isSemesterRunning(now)
						? formatInsightSemester(getLatestSemester(now))
						: undefined,
				},
				...rows.slice(0, MAX_ROWS),
			],
		};
	},
});
