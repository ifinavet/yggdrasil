import { afterAll, afterEach, beforeEach } from "vitest";
import { sumTokens } from "../search/usage";

declare module "vitest" {
	interface TaskMeta {
		evalUsage?: ReturnType<typeof sumTokens>;
	}
}

const BUDGET_USD = Number(process.env.EVAL_BUDGET_USD || 2);

const calls: unknown[][] = [];
let firstCallIndex = 0;
const { info } = console;
console.info = (...args: unknown[]) => {
	calls.push(args);
	info(...args);
};

beforeEach(() => {
	firstCallIndex = calls.length;
	const { costUsd } = sumTokens(calls);
	if (costUsd < BUDGET_USD) return;
	throw new Error(
		`Stopped at $${costUsd.toFixed(2)}. Set EVAL_BUDGET_USD to spend more than $${BUDGET_USD}.`,
	);
});

afterEach(({ task }) => {
	if (!task.concurrent) task.meta.evalUsage = sumTokens(calls.slice(firstCallIndex));
});

afterAll(() => {
	const { costUsd, ...tokens } = sumTokens(calls);
	console.log(`The evals cost $${costUsd.toFixed(4)}.`, tokens);
});
