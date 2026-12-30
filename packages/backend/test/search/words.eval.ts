import { expect, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import { writeSearchWords } from "../../convex/assistant/searchWords";
import { setup } from "../fixtures";
import { readRecording, writeRecording } from "./recordings";
import { hashWordsRequest } from "./requests";
import { storeDocuments } from "./storage";
import { requireKey, sumTokens } from "./usage";

const { documents, searchWords } = internal.assistant;

const TIMEOUT_MS = 30 * 60_000;

const getTitle = (content: string) => content.split("\n", 1)[0] ?? "";

it("search words from the model", { timeout: TIMEOUT_MS }, async () => {
	requireKey();
	const log = vi.spyOn(console, "info").mockImplementation(() => undefined);
	const { t } = await setup();
	await storeDocuments({
		reconcile: (args) => t.mutation(documents.reconcile, args),
		saveText: (args) => t.mutation(documents.saveText, args),
	});
	const saved = readRecording("words");
	const recording: typeof saved = {};
	const failures: string[] = [];
	for (;;) {
		const texts = await t.mutation(searchWords.claim, { includeOld: true });
		if (texts.length === 0) break;
		await Promise.all(
			texts.map(async ({ content }) => {
				const hash = hashWordsRequest(content);
				const title = getTitle(content);
				try {
					recording[hash] = saved[hash] ?? { title, words: await writeSearchWords(content) };
				} catch (error) {
					failures.push(`${title}: ${error}`);
				}
			}),
		);
		writeRecording("words", { ...saved, ...recording });
	}
	writeRecording("words", recording);
	console.log(`Recorded ${Object.keys(recording).length} documents.`, sumTokens(log.mock.calls));
	expect(failures, "Run the command again to ask only for the missing documents.").toEqual([]);
});
