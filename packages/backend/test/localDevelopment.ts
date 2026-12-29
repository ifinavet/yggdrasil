import { vi } from "vitest";

export function stubLocalEnvironment() {
	vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
	vi.stubEnv("APP_ENV", "local");
}
