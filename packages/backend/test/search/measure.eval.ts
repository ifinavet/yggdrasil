import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import { type LocalBackend, startLocalBackend } from "./backend";
import { buildCorpus } from "./corpus";
import { hashRequest, hasRecording, readRecording, type SearchCall } from "./recordings";
import { buildQueriesRequest, hashWordsRequest } from "./requests";
import { buildResources, storeDocuments } from "./storage";
import { SUBJECTS } from "./subjects";
import { type Subject, WORDINGS } from "./types";

const { documents, library, searchWords } = internal.assistant;

const Z_95 = 1.96;
const TOP_RANK = 3;
const TIMEOUT_MS = 15 * 60_000;

type Result = Readonly<{ subject: Subject; rank: number; topTitle?: string }>;

const titleById = new Map(buildCorpus().map(({ id, title }) => [id, title]));
const callBySubject = new Map<string, SearchCall>();

const MODES = [
	{
		mode: "question as one query",
		getCall: ({ question }: Subject): SearchCall => ({ queries: [question] }),
	},
	{
		mode: "queries from the model",
		getCall: ({ id }: Subject): SearchCall | undefined => callBySubject.get(id),
	},
].slice(0, hasRecording("queries") ? 2 : 1);

let backend: LocalBackend;

async function loadRecordedCalls() {
	const recorded = readRecording("queries");
	const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
	for (const { id, question } of SUBJECTS) {
		const entry = recorded[hashRequest(await buildQueriesRequest(question))];
		if (entry) callBySubject.set(id, entry.call);
	}
	log.mockRestore();
	expect(
		SUBJECTS.length - callBySubject.size,
		"Questions without up to date queries. Run pnpm eval:search:queries.",
	).toBe(0);
}

async function applyRecordedWords() {
	const recorded = readRecording("words");
	let missing = 0;
	for (;;) {
		const texts = await backend.callFunction(searchWords.claim, { includeOld: true });
		if (texts.length === 0) return missing;
		for (const { id, content, dueAt } of texts) {
			const entry = recorded[hashWordsRequest(content)];
			if (entry) await backend.callFunction(searchWords.save, { id, dueAt, words: entry.words });
			else missing++;
		}
	}
}

async function rankSubjects(getCall: (typeof MODES)[number]["getCall"]) {
	const results: Result[] = [];
	for (const subject of SUBJECTS) {
		const call = getCall(subject);
		if (!call) throw new Error(`No recorded queries for ${subject.id}.`);
		const titles = (await backend.callFunction(library.search, call)).map(({ title }) => title);
		results.push({
			subject,
			rank: titles.indexOf(titleById.get(subject.id) ?? "") + 1,
			topTitle: titles[0],
		});
	}
	return results;
}

function formatShare(count: number, total: number) {
	const rate = count / total;
	const scale = 1 + Z_95 ** 2 / total;
	const center = (rate + Z_95 ** 2 / (2 * total)) / scale;
	const margin =
		(Z_95 / scale) * Math.sqrt((rate * (1 - rate)) / total + Z_95 ** 2 / (4 * total ** 2));
	const [low, high] = [center - margin, center + margin].map((share) => Math.round(share * 100));
	return `${count}/${total} = ${Math.round(rate * 100)} % (${low} to ${high})`;
}

function getMedian(values: readonly number[]) {
	const sorted = [...values].sort((first, second) => first - second);
	const middle = sorted.length / 2;
	return ((sorted[Math.ceil(middle) - 1] ?? 0) + (sorted[Math.floor(middle)] ?? 0)) / 2;
}

function summarizeResults(results: readonly Result[]) {
	const ranks = results.map(({ rank }) => rank).filter((rank) => rank > 0);
	return {
		missed: formatShare(results.length - ranks.length, results.length),
		[`top ${TOP_RANK}`]: formatShare(
			ranks.filter((rank) => rank <= TOP_RANK).length,
			results.length,
		),
		"median rank when shown": ranks.length > 0 ? getMedian(ranks) : "none",
	};
}

const isResource = ({ subject }: Result) => subject.collection === "resources";

function printSummary(title: string, results: readonly Result[]) {
	console.log(`\n${title}`);
	console.table({
		...Object.fromEntries(
			WORDINGS.map((wording) => [
				wording,
				summarizeResults(results.filter(({ subject }) => subject.wording === wording)),
			]),
		),
		all: summarizeResults(results),
		"Drive documents": summarizeResults(results.filter((result) => !isResource(result))),
		"Bifrost resources": summarizeResults(results.filter(isResource)),
	});
}

function printMisses(results: readonly Result[]) {
	console.table(
		results
			.filter(({ rank }) => rank === 0)
			.map(({ subject, topTitle }) => ({
				wording: subject.wording,
				question: subject.question,
				document: `${titleById.get(subject.id)}: ${subject.title}`,
				"first result": topTitle,
			})),
	);
}

beforeAll(async () => {
	if (hasRecording("queries")) await loadRecordedCalls();
	backend = await startLocalBackend();
	await backend.deploy();
	const storedCount = await storeDocuments({
		reconcile: (args) => backend.callFunction(documents.reconcile, args),
		saveText: (args) => backend.callFunction(documents.saveText, args),
	});
	const resources = buildResources();
	await backend.importTable("resources", resources);
	expect(storedCount + resources.length).toBe(titleById.size);
}, TIMEOUT_MS);

afterAll(() => backend?.stop());

describe("local backend", () => {
	it.each([
		{ name: "any word is enough", query: "qqqq kontorstolene", isMatch: true },
		{ name: "last word as a prefix", query: "kontorsto", isMatch: true },
		{ name: "earlier word as a prefix", query: "kontorsto qqqq", isMatch: false },
		{ name: "punctuation beside a word", query: "nyttår qqqq", isMatch: true },
	])("$name", async ({ query, isMatch }) => {
		const entries = await backend.callFunction(library.search, {
			queries: [query],
			area: "boardMeetings",
		});
		const driveEntries = entries.filter(({ url }) => url.startsWith("https://docs.google.com/"));
		expect(driveEntries.length > 0).toBe(isMatch);
	});
});

it("measurement", { timeout: TIMEOUT_MS }, async () => {
	const baselines = new Map<string, Result[]>();
	for (const { mode, getCall } of MODES) {
		const results = await rankSubjects(getCall);
		baselines.set(mode, results);
		printSummary(`Without search words, ${mode}`, results);
		printMisses(results);
	}
	if (!hasRecording("queries"))
		console.log(
			"\nNOT MEASURED: queries from the model. Run pnpm eval:search:queries to record them.",
		);
	if (!hasRecording("words")) {
		console.log(
			"\nNOT MEASURED: search with search words. Every rate above is without them. Run pnpm eval:search:words to record them.",
		);
		return;
	}

	expect(
		await applyRecordedWords(),
		"Documents without up to date search words. Run pnpm eval:search:words.",
	).toBe(0);
	for (const { mode, getCall } of MODES) {
		const results = await rankSubjects(getCall);
		printSummary(`With search words, ${mode}`, results);
		printMisses(results);
		const baseline = baselines.get(mode) ?? [];
		const wasMissed = (index: number) => baseline[index]?.rank === 0;
		console.table({
			"missed only without search words": results.filter(
				({ rank }, index) => rank > 0 && wasMissed(index),
			).length,
			"missed only with search words": results.filter(
				({ rank }, index) => rank === 0 && !wasMissed(index),
			).length,
		});
	}
});
