import { defineConfig } from "vitest/config";
import backendConfig from "../../vitest.config";

const { server, env } = backendConfig.test ?? {};

export default defineConfig({
	test: {
		environment: "node",
		server,
		env,
		include: ["test/search/*.eval.ts"],
		reporters: ["default"],
	},
});
