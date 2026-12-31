import { afterAll, beforeEach } from "vitest";
import { sumTokens } from "../search/usage";

const BUDGET_USD = Number(process.env.EVAL_BUDGET_USD || 2);

const calls: unknown[][] = [];
const { info } = console;
console.info = (...args: unknown[]) => {
	calls.push(args);
	info(...args);
};

beforeEach(() => {
	const { costUsd } = sumTokens(calls);
	if (costUsd < BUDGET_USD) return;
	throw new Error(
		`Stopped at $${costUsd.toFixed(2)}. Set EVAL_BUDGET_USD to spend more than $${BUDGET_USD}.`,
	);
});

afterAll(() => {
	const { costUsd, ...tokens } = sumTokens(calls);
	console.log(`The evals cost $${costUsd.toFixed(4)}.`, tokens);
});
