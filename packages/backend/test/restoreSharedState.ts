import { afterAll, vi } from "vitest";
import { trackedEmail } from "../convex/lib/trackedEmail";

const env = { ...process.env };
const emailConfig = { ...trackedEmail.config };

afterAll(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	for (const name of Object.keys(process.env)) {
		if (!(name in env)) delete process.env[name];
	}
	Object.assign(process.env, env);
	Object.assign(trackedEmail.config, emailConfig);
});
