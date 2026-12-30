import { afterEach, describe, expect, it, vi } from "vitest";
import { isLocalDevelopment } from "../auth/local";
import { getBifrostOrigin, getHuginOrigin, getMidgardOrigin } from "./origins";

afterEach(() => {
	vi.unstubAllEnvs();
});

const local = ["http://localhost:3001", "http://localhost:3003", "http://localhost:3000"];
const hosted = ["https://bifrost.ifinavet.no", "https://hugin.ifinavet.no", "https://ifinavet.no"];
const LOCAL_CONVEX = "http://127.0.0.1:3210";
const HOSTED_CONVEX = "https://example.convex.cloud";

describe("app origins", () => {
	it.each([
		{
			mode: "mocked sign-in, local Convex",
			app: "local",
			convex: LOCAL_CONVEX,
			mock: true,
			origins: local,
		},
		{ mode: "Clerk dev, local Convex", app: undefined, convex: LOCAL_CONVEX, origins: local },
		{
			mode: "Clerk dev, localhost",
			app: undefined,
			convex: "http://localhost:3212",
			origins: local,
		},
		{ mode: "hosted Convex", app: undefined, convex: HOSTED_CONVEX, origins: hosted },
		{
			mode: "hosted Convex with APP_ENV=local",
			app: "local",
			convex: HOSTED_CONVEX,
			origins: hosted,
		},
		{ mode: "no Convex address", app: "local", convex: undefined, origins: hosted },
		{
			mode: "a hosted address containing localhost",
			app: "local",
			convex: "https://localhost:3210.example.com",
			origins: hosted,
		},
	])("follow where Convex runs: $mode", ({ app, convex, mock = false, origins: expected }) => {
		vi.stubEnv("APP_ENV", app);
		vi.stubEnv("CONVEX_CLOUD_URL", convex);

		expect([getBifrostOrigin(), getHuginOrigin(), getMidgardOrigin()]).toEqual(expected);
		expect(isLocalDevelopment()).toBe(mock);
	});
});
