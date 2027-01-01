import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { group, mean } from "d3-array";
import { z } from "zod";

const FOLDER = path.resolve(import.meta.dirname, "../../node_modules/.cache/assistant-evals");

const evalResult = z.object({
	name: z.string(),
	isPassed: z.boolean(),
	seconds: z.number(),
	requests: z.number(),
	inputTokens: z.number(),
	cacheReadTokens: z.number(),
	cacheWriteTokens: z.number(),
	outputTokens: z.number(),
	costUsd: z.number(),
});
const savedRun = z.object({ commit: z.string(), results: z.array(evalResult) });

export type EvalResult = z.infer<typeof evalResult>;
type Results = readonly EvalResult[];

const METRICS: Readonly<Record<string, (result: EvalResult) => number>> = {
	"passed, %": ({ isPassed }) => (isPassed ? 100 : 0),
	seconds: ({ seconds }) => seconds,
	"model requests": ({ requests }) => requests,
	"input tokens": ({ inputTokens }) => inputTokens,
	"cache read tokens": ({ cacheReadTokens }) => cacheReadTokens,
	"cache write tokens": ({ cacheWriteTokens }) => cacheWriteTokens,
	"output tokens": ({ outputTokens }) => outputTokens,
	"cost, US cents": ({ costUsd }) => costUsd * 100,
};

export const readCommit = () =>
	execFileSync("git", ["describe", "--always", "--dirty", "--exclude=*"], {
		encoding: "utf8",
	}).trim();

const buildPath = (label: string) => path.join(FOLDER, `${label.replaceAll(/[^\w.-]/g, "-")}.json`);

function readRun(label: string): z.infer<typeof savedRun> {
	const file = buildPath(label);
	if (!existsSync(file)) return { commit: "", results: [] };
	return savedRun.parse(JSON.parse(readFileSync(file, "utf8")));
}

export const readResults = (label: string) => readRun(label).results;

export function saveResults(label: string, newResults: Results) {
	const commit = readCommit();
	const saved = readRun(label);
	const results = [...(saved.commit === commit ? saved.results : []), ...newResults];
	mkdirSync(FOLDER, { recursive: true });
	writeFileSync(buildPath(label), JSON.stringify({ commit, results }, null, "\t"));
	return results;
}

const groupByQuestion = (results: Results) => group(results, ({ name }) => name);

function selectSharedQuestions(results: Results, otherResults: Results) {
	const names = new Set(otherResults.map(({ name }) => name));
	return results.filter(({ name }) => names.has(name));
}

const calculateAverage = (results: Results, getFigure: (result: EvalResult) => number) =>
	mean(groupByQuestion(results).values(), (answers) => mean(answers, getFigure)) ?? 0;

const roundFigure = (figure: number) => Number(figure.toFixed(figure < 100 ? 2 : 0));

export function summarizeResults(results: Results, baseline: Results) {
	const sharedResults = selectSharedQuestions(results, baseline);
	const sharedBaseline = selectSharedQuestions(baseline, results);
	return Object.fromEntries(
		Object.entries(METRICS).map(([metric, getFigure]) => {
			if (sharedBaseline.length === 0)
				return [metric, { average: roundFigure(calculateAverage(results, getFigure)) }];
			const baselineAverage = calculateAverage(sharedBaseline, getFigure);
			const average = calculateAverage(sharedResults, getFigure);
			return [
				metric,
				{
					baseline: roundFigure(baselineAverage),
					average: roundFigure(average),
					"change, %": roundFigure((average / baselineAverage - 1) * 100),
				},
			];
		}),
	);
}

const formatPassCount = (results: Results) =>
	`${results.filter(({ isPassed }) => isPassed).length} of ${results.length}`;

export function listFailedQuestions(results: Results, baseline: Results) {
	const baselineByQuestion = groupByQuestion(baseline);
	return [...groupByQuestion(results)].flatMap(([question, answers]) => {
		const baselineAnswers = baselineByQuestion.get(question) ?? [];
		if ([...answers, ...baselineAnswers].every(({ isPassed }) => isPassed)) return [];
		return [
			{ question, baseline: formatPassCount(baselineAnswers), passed: formatPassCount(answers) },
		];
	});
}
