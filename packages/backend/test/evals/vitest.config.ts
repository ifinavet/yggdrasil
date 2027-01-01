import { defineConfig } from "vitest/config";
import backendConfig from "../../vitest.config";
import { EvalReporter } from "./reporter";

const DEFAULT_EVALS = /^(?:answers|suggested changes|no suggestion) /;

if (!process.env.OPENROUTER_API_KEY)
	throw new Error("Set OPENROUTER_API_KEY to run the evals. They call the real model.");

const { environment, server, env } = backendConfig.test ?? {};

export default defineConfig({
	test: {
		environment,
		server,
		env,
		include: ["test/evals/**/*.eval.ts"],
		setupFiles: ["test/evals/spending.ts"],
		testNamePattern: DEFAULT_EVALS,
		silent: false,
		reporters: ["default", new EvalReporter()],
		testTimeout: 120_000,
	},
});
