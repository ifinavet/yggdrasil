import { REPOSITORY_URL } from "@workspace/shared/constants";
import { splitSearchWords, sum } from "@workspace/shared/utils";
import { strFromU8, unzipSync } from "fflate";
import type { Entry } from "./library";

const ARCHIVE_URL = `${REPOSITORY_URL}/archive/refs/heads/main.zip`;
const TIMEOUT_MS = 20_000;

const SOURCE_FILE = /\.(?:tsx?|md)$/;
const SKIPPED_FILE = /\/(?:_generated|tests?)\/|\.test\.|seed\.ts/i;

const MAX_FILES = 10;
const MAX_LINES_PER_FILE = 5;
const MAX_LINE_LENGTH = 200;
const MAX_LINES_PER_READ = 400;
const PATH_WEIGHT = 1.5;

type CodeFile = Readonly<{ path: string; text: string }>;

const removeRootFolder = (name: string) => name.slice(name.indexOf("/") + 1);

const isSearchable = (path: string) => SOURCE_FILE.test(path) && !SKIPPED_FILE.test(path);

async function downloadCode(): Promise<CodeFile[]> {
	const response = await fetch(ARCHIVE_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
	const files = unzipSync(new Uint8Array(await response.arrayBuffer()), {
		filter: ({ name }) => isSearchable(removeRootFolder(name)),
	});
	return Object.entries(files).map(([name, content]) => ({
		path: removeRootFolder(name),
		text: strFromU8(content),
	}));
}

const toEntry = (path: string, text: string): Entry => ({
	key: path,
	title: path,
	url: encodeURI(`${REPOSITORY_URL}/blob/main/${path}`),
	detail: "Koden på GitHub",
	text,
});

const selectTopScored = <Item extends { score: number }>(items: readonly Item[], limit: number) =>
	items
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score)
		.slice(0, limit);

function getMatchingLines(text: string, scoreText: (text: string) => number) {
	const lines = text
		.split("\n")
		.map((line, index) => ({ line: line.trim(), number: index + 1, score: scoreText(line) }))
		.filter(({ line }) => !line.startsWith("import "));
	return selectTopScored(lines, MAX_LINES_PER_FILE)
		.sort((a, b) => a.number - b.number)
		.map(({ line, number }) => `${number}: ${line.slice(0, MAX_LINE_LENGTH)}`);
}

function searchFiles(files: readonly CodeFile[], queries: readonly string[]) {
	const words = [...new Set(splitSearchWords(queries.join(" ")))];
	const contents = files.map(({ path, text }) => `${path}\n${text}`.toLocaleLowerCase("nb"));
	// A rare word says more about where the answer is than a word that is in most files.
	const weights = words.map((word) => {
		const matches = contents.filter((content) => content.includes(word)).length;
		return { word, weight: Math.log(1 + files.length / matches) };
	});
	const scoreText = (text: string) => {
		const lower = text.toLocaleLowerCase("nb");
		return sum(weights, ({ word, weight }) => (lower.includes(word) ? weight : 0));
	};
	const scored = files.map((file) => ({
		...file,
		score: scoreText(file.text) + PATH_WEIGHT * scoreText(file.path),
	}));
	return selectTopScored(scored, MAX_FILES).map(({ path, text }) =>
		toEntry(path, getMatchingLines(text, scoreText).join("\n")),
	);
}

function readFile({ path, text }: CodeFile, fromLine: number) {
	const lines = text.split("\n");
	if (fromLine > lines.length) return null;
	const end = Math.min(fromLine + MAX_LINES_PER_READ - 1, lines.length);
	const range = `Linje ${fromLine} til ${end} av ${lines.length}`;
	return toEntry(path, [range, ...lines.slice(fromLine - 1, end)].join("\n"));
}

export class Codebase {
	private files?: Promise<CodeFile[]>;

	private loadFiles() {
		this.files ??= downloadCode();
		return this.files;
	}

	async search(queries: readonly string[]) {
		return searchFiles(await this.loadFiles(), queries);
	}

	async read(path: string, fromLine: number) {
		const file = (await this.loadFiles()).find((candidate) => candidate.path === path);
		return file ? readFile(file, fromLine) : null;
	}
}
