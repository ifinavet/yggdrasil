import { afterEach, describe, expect, it, vi } from "vitest";
import { bifrostOrigin, huginOrigin, midgardOrigin } from "./origins";

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("app origins", () => {
	it.each([
		{ app: "Bifrost", origin: bifrostOrigin, hosted: "https://bifrost.ifinavet.no", port: 3001 },
		{ app: "Hugin", origin: huginOrigin, hosted: "https://hugin.ifinavet.no", port: 3003 },
		{ app: "Midgard", origin: midgardOrigin, hosted: "https://ifinavet.no", port: 3000 },
	])("links to $app locally only during local development", ({ origin, hosted, port }) => {
		expect(origin()).toBe(hosted);

		vi.stubEnv("APP_ENV", "local");
		expect(origin()).toBe(hosted);

		vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
		expect(origin()).toBe(`http://localhost:${port}`);
	});
});
