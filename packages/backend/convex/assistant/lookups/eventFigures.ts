import {
	buildCompanyBuckets,
	buildFoodBuckets,
	buildProductBuckets,
	buildWeekBuckets,
	COMPANY_KIND_BUCKETS,
	COMPANY_KIND_LABELS,
	type EventBuckets,
	filterRegisteredEvents,
	formatInsightSemester,
	formatShare,
	getAttendance,
	getAverageTurnout,
	getCapacity,
	getDemand,
	getFillTime,
	type InsightEvent,
	isSemesterEvent,
	listInsightSemesters,
	REGISTRATION_LOG_START,
	SIZE_BUCKETS,
	SIZE_LABELS,
	WEEK_LABELS,
	WEEKDAY_BUCKETS,
	WEEKDAY_LABELS,
} from "@workspace/shared/insight";
import {
	formatDay,
	getHourStart,
	getLatestSemester,
	getOsloDay,
	isSemesterRunning,
	PRESENTATION_WEEKDAYS,
} from "@workspace/shared/time";
import { formatList, formatOrList } from "@workspace/shared/utils";
import { z } from "zod";
import { api } from "../../_generated/api";
import {
	ARCHIVE_NOTE,
	defineLookup,
	INSIGHT_PATH,
	INSIGHT_START_LABEL,
	type Lookup,
} from "./define";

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

const eventDays = formatList(
	PRESENTATION_WEEKDAYS.map((weekday) => `${WEEKDAY_LABELS[weekday - 1]?.toLowerCase()}er`),
);

const OPPORTUNITY_RULES = `Slik finner du etterspørsel, tapte muligheter og forslag:
- Undersøk tallene før du svarer. Tall for hele semesteret viser ikke hva som skiller arrangementene, så hent dem også per ukedag, per størrelse og per produkt, og kombiner to inndelinger når det kan vise mer enn én. Skriv hvilke arrangementer som har venteliste, og hvilke som har ledige plasser. Bruk get_companies når det gjelder bedrifter, og se etter outreachReasons.
- Innsikt har alt grafer per semester, produkt, ukedag, uke, størrelse og mat hver for seg. Vis heller en sammenheng de ikke viser, i et diagram som viser hovedpoenget ditt.
- En tapt mulighet er venteliste på noen arrangementer og ledige plasser på andre, bedrifter studentene vil til som ikke har søkt, eller tilbud bedrifter takket nei til. Skriv hvor stor den er i tall.
- Navet setter opp arrangementer på ${eventDays}. Foreslå ikke andre ukedager, og trekk ikke fram enkelte arrangementer på andre dager som et mønster.
- Gi høyst tre forslag, det viktigste først. Hvert forslag sier hva Navet skal gjøre, og hvilket tall det bygger på. Har tallene ikke grunnlag for et forslag, sier du det i stedet for å gi et generelt råd.
- Tallene viser et mønster, ikke årsaken. Skriv det i én setning, og nevn en annen mulig forklaring når du har sett en i tallene. Skriv hvor mange arrangementer det bygger på når de er få, og foreslå da å prøve det ut før Navet endrer noe fast.`;

const FIGURES_LEGEND = `Slik leser du tallene om arrangementer:
- wanted er påmeldte og venteliste, wantedShare er wanted av plassene, og wantedPerEvent er snittet per arrangement. queue er de som sto på venteliste eller ikke svarte på tilbud om plass, og unusedSeats er plasser ingen tok. fullEvents er arrangementer der alle plassene var tatt.
- Alle tallene er lagt sammen over arrangementene, så samme student kan telle flere ganger. Skriv derfor påmeldinger eller plasser, ikke antall studenter.
- attendance er oppmøtet på de arrangementene der alt er ført (events). hoursToFull er timer fra påmeldingen åpnet til det ble fullt, målt på de fulle arrangementene (events) som åpnet etter ${formatDay(getOsloDay(REGISTRATION_LOG_START), "long")}.
- En kombinasjon som mangler, har ingen arrangementer. Bruk null for den i et diagram.`;

type Dimension = (typeof DIMENSIONS)[number];
const RANKED_DIMENSIONS: ReadonlySet<Dimension> = new Set(["product", "food", "company"]);

const formatChoices = (labels: readonly string[]) =>
	formatOrList(labels.map((label) => `«${label}»`));

const input = z.object({
	groupBy: z
		.array(z.enum(DIMENSIONS))
		.min(1)
		.max(2)
		.refine((dimensions) => new Set(dimensions).size === dimensions.length, "Velg to ulike.")
		.describe(
			"Hva tallene deles etter. Med to får du hver kombinasjon, for eksempel weekday og product.",
		),
	filters: z
		.array(
			z.object({
				dimension: z.enum(DIMENSIONS),
				values: z.array(z.string().trim().min(1).max(100)).min(1).max(20),
			}),
		)
		.max(DIMENSIONS.length)
		.optional()
		.describe(
			`Avgrens til noen verdier. semester skrives «Høsten 2026» og weekday «Mandag». week er ${formatChoices(WEEK_LABELS)}, size er ${formatChoices(SIZE_LABELS)}, og companyKind er ${formatChoices(COMPANY_KIND_LABELS)}. Utelat den for alt.`,
		),
});

type Input = z.infer<typeof input>;

function buildBuckets(
	events: readonly InsightEvent[],
	now: number,
): Record<Dimension, EventBuckets> {
	const semesters = listInsightSemesters(now);
	return {
		semester: {
			labels: semesters.map(formatInsightSemester),
			bucketIndex: (event) => semesters.findIndex((semester) => isSemesterEvent(event, semester)),
		},
		weekday: WEEKDAY_BUCKETS,
		week: buildWeekBuckets(events),
		size: SIZE_BUCKETS,
		product: buildProductBuckets(events),
		food: buildFoodBuckets(events),
		companyKind: COMPANY_KIND_BUCKETS,
		company: buildCompanyBuckets(events),
	};
}

const roundFigure = (value: number) => Math.round(value * 10) / 10;

function getDemandFigures(events: readonly InsightEvent[]) {
	const registeredEvents = filterRegisteredEvents(events);
	if (registeredEvents.length === 0) return {};
	const { seats, wanted, demand } = getDemand(registeredEvents);
	const { unused, queue } = getCapacity(registeredEvents);
	return {
		seats,
		wanted,
		wantedShare: demand === null ? undefined : formatShare(demand),
		wantedPerEvent: roundFigure(wanted / registeredEvents.length),
		unusedSeats: unused,
		queue,
		fullEvents: registeredEvents.filter(({ registered, limit }) => registered >= limit).length,
	};
}

function getGroupFigures(events: readonly InsightEvent[]) {
	const attendance = getAttendance(events);
	const turnout = getAverageTurnout(events);
	const fillTime = getFillTime(events);
	return {
		events: events.length,
		...getDemandFigures(events),
		attendance:
			attendance.rate === null
				? "ikke ført"
				: { rate: formatShare(attendance.rate), events: attendance.eligible },
		attendedPerEvent:
			turnout.average === null
				? undefined
				: { average: roundFigure(turnout.average), events: turnout.measuredCount },
		hoursToFull:
			fillTime.median === null
				? undefined
				: { median: roundFigure(fillTime.median), events: fillTime.filled },
	};
}

const matchesLabel = (label: string, value: string) => label.toLowerCase() === value.toLowerCase();

function selectEvents(
	events: readonly InsightEvent[],
	buckets: Record<Dimension, EventBuckets>,
	filters: NonNullable<Input["filters"]>,
) {
	for (const { dimension, values } of filters) {
		const { labels } = buckets[dimension];
		if (!values.every((value) => labels.some((label) => matchesLabel(label, value))))
			return `Ukjent verdi for ${dimension}. Velg blant: ${labels.slice(0, MAX_CHOICES).join(", ")}.`;
	}
	return events.filter((event) =>
		filters.every(({ dimension, values }) => {
			const { labels, bucketIndex } = buckets[dimension];
			const label = labels[bucketIndex(event) ?? -1];
			return label !== undefined && values.some((value) => matchesLabel(label, value));
		}),
	);
}

export function buildEventFigures(
	events: readonly InsightEvent[],
	{ groupBy, filters = [] }: Input,
	now: number,
) {
	const buckets = buildBuckets(events, now);
	const selectedEvents = selectEvents(events, buckets, filters);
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
	if (groupBy.length > 1 && groups.size > MAX_ROWS)
		return `Det ble ${groups.size} kombinasjoner, og du kan få høyst ${MAX_ROWS}. Avgrens med filters, eller del etter bare én ting.`;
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
	return isRanked ? rows.sort((a, b) => (b.wanted ?? 0) - (a.wanted ?? 0)) : rows;
}

export const eventFigures: Lookup = defineLookup({
	description: `Regn ut etterspørsel, venteliste, ledige plasser og oppmøte for alle holdte arrangementer siden ${INSIGHT_START_LABEL}, delt etter det du velger. weekday er ukedag, week er uke i semesteret, size er antall plasser, food er mat, og companyKind er om bedriften har vært her før. Bruk den for å sammenligne arrangementer, og når brukeren spør om etterspørsel, hva Navet går glipp av, eller hvordan Navet kan nå flere studenter eller bedrifter. Kombiner to inndelinger for å finne sammenhenger Innsikt ikke viser.`,
	rules: [FIGURES_LEGEND, ARCHIVE_NOTE, OPPORTUNITY_RULES],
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
