import { BIFROST_URL, HUGIN_URL, MIDGARD_URL } from "@workspace/shared/constants";
import { formatCount } from "@workspace/shared/products";
import { OSLO_TIME_ZONE } from "@workspace/shared/time";
import { sum } from "@workspace/shared/utils";
import { z } from "zod";
import type { Entry } from "./library";

const PROJECT_ID = 82325;
const TIMEOUT_MS = 20_000;
const MIN_VISITS_FOR_ANONYMITY = 5;
const MAX_PAGES = 20;

const host = (url: string) => new URL(url).host;
const MIDGARD_HOSTS = [host(MIDGARD_URL), `www.${host(MIDGARD_URL)}`];
const SITES = [
	{ name: host(MIDGARD_URL), hosts: MIDGARD_HOSTS },
	{ name: "Bifrost", hosts: [host(BIFROST_URL)] },
	{ name: "Hugin", hosts: [host(HUGIN_URL)] },
];

const PAGE_WITHOUT_PERSONAL_ID =
	/^\/(?:(?:organization|job-listings|contact|students|events|companies|info)(?:\/[\w%-]{1,100})?)?$/;

const sqlList = (hosts: readonly string[]) => `('${hosts.join("', '")}')`;
const ALL_SITES = sqlList(SITES.flatMap(({ hosts }) => hosts));

const visits = (since: string, hosts: string) => `uniq($session_id) AS visits FROM events
	WHERE event = '$pageview' AND timestamp <= now() AND timestamp >= ${since}
	AND properties.$host IN ${hosts}`;

const daysAgo = (days: number) => `now() - toIntervalDay(${days})`;

const queries = (days: number) => {
	const start = daysAgo(days);
	const allVisits = visits(daysAgo(days * 2), ALL_SITES);
	const top = `HAVING visits >= ${MIN_VISITS_FOR_ANONYMITY} ORDER BY visits DESC`;
	return {
		periods: `SELECT properties.$host AS host, if(timestamp >= ${start}, 'now', 'before') AS period,
			${allVisits} GROUP BY host, period LIMIT 50`,
		months: `SELECT properties.$host AS host,
			formatDateTime(toTimeZone(timestamp, '${OSLO_TIME_ZONE}'), '%Y-%m') AS month,
			${visits("toStartOfMonth(now() - toIntervalMonth(11))", ALL_SITES)}
			GROUP BY host, month ORDER BY month LIMIT 100`,
		pages: `SELECT properties.$pathname AS path, ${visits(start, sqlList(MIDGARD_HOSTS))}
			GROUP BY path ${top} LIMIT 60`,
		channels: `SELECT session.$channel_type AS channel, ${visits(start, sqlList(MIDGARD_HOSTS))}
			GROUP BY channel ${top} LIMIT 10`,
	};
};

const count = z.number().int();
const perHost = z.tuple([z.string(), z.string(), count]);
const perName = z.tuple([z.string().nullable(), count]);

async function run<Row>(key: string, query: string, row: z.ZodType<Row>) {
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
	const sql = queries(days);
	const [periods, months] = await Promise.all([
		run(key, sql.periods, perHost),
		run(key, sql.months, perHost),
	]);
	const [pages, channels] = await Promise.all([
		run(key, sql.pages, perName),
		run(key, sql.channels, perName),
	]);
	const visitsIn = (rows: typeof periods, hosts: readonly string[], when: string) => {
		const matching = rows.filter(([name, time]) => hosts.includes(name) && time === when);
		return formatCount(sum(matching, ([, , number]) => number));
	};
	const inMonth = (month: string) =>
		SITES.map(({ name, hosts }) => `${name} ${visitsIn(months, hosts, month)}`).join(", ");
	return {
		key: `traffic-${days}`,
		title: "Besøk på nettsidene",
		url: `https://eu.posthog.com/project/${PROJECT_ID}/web`,
		detail: "PostHog · oppdatert nå",
		text: [
			"Et besøk er én økt, uansett hvor mange sider den besøkende åpner.",
			"",
			`Besøk siste ${days} dager (perioden før):`,
			...SITES.map(
				({ name, hosts }) =>
					`${name}: ${visitsIn(periods, hosts, "now")} (${visitsIn(periods, hosts, "before")})`,
			),
			"",
			"Besøk per måned, den siste måneden er ikke ferdig:",
			...[...new Set(months.map(([, month]) => month))].map(
				(month) => `${month}: ${inMonth(month)}`,
			),
			"",
			`Mest besøkte sider på ${host(MIDGARD_URL)} siste ${days} dager:`,
			...pages
				.filter(([path]) => PAGE_WITHOUT_PERSONAL_ID.test(path ?? ""))
				.slice(0, MAX_PAGES)
				.map(([path, number]) => `${path}: ${formatCount(number)}`),
			"",
			`Hvor besøkene på ${host(MIDGARD_URL)} kom fra siste ${days} dager:`,
			...channels.map(([channel, number]) => `${channel ?? "Ukjent"}: ${formatCount(number)}`),
		].join("\n"),
	};
}
