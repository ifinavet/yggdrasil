import { defineConfig } from "vitest/config";
import backendConfig from "../../vitest.config";

if (!process.env.OPENROUTER_API_KEY)
	throw new Error("Set OPENROUTER_API_KEY to run the evals. They call the real model.");

const { environment, server, env } = backendConfig.test ?? {};

export default defineConfig({
	test: {
		environment,
		server,
		env,
		include: ["test/evals/**/*.eval.ts"],
		testTimeout: 120_000,
	},
});
