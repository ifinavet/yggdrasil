import { afterAll, vi } from "vitest";
import { trackedEmail } from "../convex/lib/trackedEmail";
import { stopBackgroundWork } from "./backgroundWork";

const env = { ...process.env };
const emailConfig = { ...trackedEmail.config };

afterAll(async () => {
	vi.useRealTimers();
	await stopBackgroundWork();
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
	for (const name of Object.keys(process.env)) {
		if (!(name in env)) delete process.env[name];
	}
	Object.assign(process.env, env);
	Object.assign(trackedEmail.config, emailConfig);
});
