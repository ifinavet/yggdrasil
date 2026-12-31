import { BIFROST_URL, HUGIN_URL, MIDGARD_URL } from "@workspace/shared/constants";
import { formatCount } from "@workspace/shared/products";
import { addOsloDays, OSLO_TIME_ZONE } from "@workspace/shared/time";
import { sum } from "@workspace/shared/utils";
import { z } from "zod";
import type { Id } from "../_generated/dataModel";
import { MIN_GROUP_FOR_ANONYMITY } from "../lib/anonymity";
import type { Entry } from "./library";

const PROJECT_ID = 82325;
const TIMEOUT_MS = 20_000;
const MAX_PAGES = 20;
const MAX_EVENT_ROWS = 5000;
const EVENT_VISIT_DAYS = 180;
const UNKNOWN_SOURCE = "Ukjent";
const SAFE_IDENTIFIER = /^[\w-]+$/;

const getHost = (url: string) => new URL(url).host;
const MIDGARD_HOSTS = [getHost(MIDGARD_URL), `www.${getHost(MIDGARD_URL)}`];
const SITES = [
	{ name: getHost(MIDGARD_URL), hosts: MIDGARD_HOSTS },
	{ name: "Bifrost", hosts: [getHost(BIFROST_URL)] },
	{ name: "Hugin", hosts: [getHost(HUGIN_URL)] },
];

const PAGE_WITHOUT_PERSONAL_ID =
	/^\/(?:(?:organization|job-listings|contact|students|events|companies|info)(?:\/[\w%-]{1,100})?)?$/;

const toSqlList = (values: readonly string[]) => `('${values.join("', '")}')`;
const ALL_SITES = toSqlList(SITES.flatMap(({ hosts }) => hosts));

const selectVisits = (since: string, hosts: string) => `uniq($session_id) AS visits FROM events
	WHERE event = '$pageview' AND timestamp <= now() AND timestamp >= ${since}
	AND properties.$host IN ${hosts}`;

const subtractDays = (days: number) => `now() - toIntervalDay(${days})`;

const writeQueries = (days: number) => {
	const start = subtractDays(days);
	const allVisits = selectVisits(subtractDays(days * 2), ALL_SITES);
	const top = `HAVING visits >= ${MIN_GROUP_FOR_ANONYMITY} ORDER BY visits DESC`;
	return {
		periods: `SELECT properties.$host AS host, if(timestamp >= ${start}, 'now', 'before') AS period,
			${allVisits} GROUP BY host, period LIMIT 50`,
		months: `SELECT properties.$host AS host,
			formatDateTime(toTimeZone(timestamp, '${OSLO_TIME_ZONE}'), '%Y-%m') AS month,
			${selectVisits("toStartOfMonth(now() - toIntervalMonth(11))", ALL_SITES)}
			GROUP BY host, month ORDER BY month LIMIT 100`,
		pages: `SELECT properties.$pathname AS path, ${selectVisits(start, toSqlList(MIDGARD_HOSTS))}
			GROUP BY path ${top} LIMIT 60`,
		channels: `SELECT session.$channel_type AS channel, ${selectVisits(start, toSqlList(MIDGARD_HOSTS))}
			GROUP BY channel ${top} LIMIT 10`,
	};
};

const count = z.number().int();
const hostRow = z.tuple([z.string(), z.string(), count]);
const sourceRow = z.tuple([z.string(), z.string().nullable(), count]);
const nameRow = z.tuple([z.string().nullable(), count]);

async function runQuery<Row>(key: string, query: string, row: z.ZodType<Row>) {
	const response = await fetch(`https://eu.posthog.com/api/projects/${PROJECT_ID}/query/`, {
		method: "POST",
		headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
		body: JSON.stringify({ query: { kind: "HogQLQuery", query } }),
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`PostHog responded with ${response.status}`);
	return z.object({ results: z.array(row) }).parse(await response.json()).results;
}

export async function loadTraffic(days: number): Promise<Entry | null> {
	const key = process.env.POSTHOG_PERSONAL_API_KEY;
	if (!key) return null;
	const sql = writeQueries(days);
	const [periods, months] = await Promise.all([
		runQuery(key, sql.periods, hostRow),
		runQuery(key, sql.months, hostRow),
	]);
	const [pages, channels] = await Promise.all([
		runQuery(key, sql.pages, nameRow),
		runQuery(key, sql.channels, nameRow),
	]);
	const countVisits = (rows: typeof periods, hosts: readonly string[], month: string) => {
		const matching = rows.filter(([name, time]) => hosts.includes(name) && time === month);
		return formatCount(sum(matching, ([, , number]) => number));
	};
	const describeMonth = (month: string) =>
		SITES.map(({ name, hosts }) => `${name} ${countVisits(months, hosts, month)}`).join(", ");
	return {
		key: `traffic-${days}`,
		title: "Besøk på nettsidene",
		url: `https://eu.posthog.com/project/${PROJECT_ID}/web`,
		detail: "PostHog, oppdatert nå",
		text: [
			"Et besøk er én økt, uansett hvor mange sider den besøkende åpner.",
			"",
			`Besøk siste ${days} dager (perioden før):`,
			...SITES.map(
				({ name, hosts }) =>
					`${name}: ${countVisits(periods, hosts, "now")} (${countVisits(periods, hosts, "before")})`,
			),
			"",
			"Besøk per måned, den siste måneden er ikke ferdig:",
			...[...new Set(months.map(([, month]) => month))].map(
				(month) => `${month}: ${describeMonth(month)}`,
			),
			"",
			`Mest besøkte sider på ${getHost(MIDGARD_URL)} siste ${days} dager:`,
			...pages
				.filter(([path]) => PAGE_WITHOUT_PERSONAL_ID.test(path ?? ""))
				.slice(0, MAX_PAGES)
				.map(([path, number]) => `${path}: ${formatCount(number)}`),
			"",
			`Hvor besøkene på ${getHost(MIDGARD_URL)} kom fra siste ${days} dager:`,
			...channels.map(
				([channel, number]) => `${channel ?? UNKNOWN_SOURCE}: ${formatCount(number)}`,
			),
		].join("\n"),
	};
}

type VisitedEvent = Readonly<{ _id: Id<"events">; slug?: string; eventStart: number }>;
export type EventVisits = Readonly<{ eventId: Id<"events">; source: string; visits: number }>;

export async function loadEventVisits(
	events: readonly VisitedEvent[],
): Promise<EventVisits[] | null> {
	const key = process.env.POSTHOG_PERSONAL_API_KEY;
	if (!key) return null;
	const idsByPath = new Map<string, Id<"events">>(
		events.flatMap(({ _id, slug }) =>
			[_id, slug ?? _id]
				.filter((identifier) => SAFE_IDENTIFIER.test(identifier))
				.map((identifier) => [`/events/${identifier}`, _id] as const),
		),
	);
	const firstStart = Math.min(...events.map(({ eventStart }) => eventStart));
	const since = `toDateTime('${addOsloDays(firstStart, -EVENT_VISIT_DAYS)} 00:00:00')`;
	const rows = await runQuery(
		key,
		`SELECT properties.$pathname AS path, session.$channel_type AS source,
			${selectVisits(since, toSqlList(MIDGARD_HOSTS))}
			AND properties.$pathname IN ${toSqlList([...idsByPath.keys()])}
			GROUP BY path, source ORDER BY visits DESC LIMIT ${MAX_EVENT_ROWS}`,
		sourceRow,
	);
	return rows.flatMap(([path, source, visits]) => {
		const eventId = idsByPath.get(path);
		return eventId ? [{ eventId, source: source ?? UNKNOWN_SOURCE, visits }] : [];
	});
}
