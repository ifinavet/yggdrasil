import type { Reporter, TestCase } from "vitest/node";
import {
	type EvalResult,
	listFailedQuestions,
	readCommit,
	readResults,
	saveResults,
	summarizeResults,
} from "./results";

const MS_PER_SECOND = 1000;

export class EvalReporter implements Reporter {
	private readonly commit = readCommit();
	private readonly results: EvalResult[] = [];

	onTestCaseResult(testCase: TestCase) {
		const { evalUsage } = testCase.meta();
		if (!evalUsage?.requests) return;
		this.results.push({
			name: testCase.fullName,
			isPassed: testCase.ok(),
			seconds: (testCase.diagnostic()?.duration ?? 0) / MS_PER_SECOND,
			...evalUsage,
		});
	}

	onTestRunEnd() {
		if (this.results.length === 0) return;
		const label = process.env.EVAL_LABEL || this.commit;
		const baselineLabel = process.env.EVAL_BASELINE;
		const results = saveResults(label, this.commit, this.results);
		const baseline = baselineLabel ? readResults(baselineLabel) : [];
		if (baselineLabel && baseline.length === 0)
			console.warn(`Found no results named ${baselineLabel}.`);
		console.log(`\nAverage per question for ${label}, from ${results.length} answers:`);
		console.table(summarizeResults(results, baseline));
		const failedQuestions = listFailedQuestions(results, baseline);
		if (failedQuestions.length > 0) console.table(failedQuestions);
		console.log(`Set EVAL_BASELINE=${label} to compare another version with this one.`);
	}
}
