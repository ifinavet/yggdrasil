import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setup, type TestBackend } from "../../test/fixtures";
import { stubLocalEnvironment } from "../../test/localDevelopment";
import { internal } from "../_generated/api";

let t: TestBackend;

beforeEach(async () => {
	vi.useFakeTimers();
	({ t } = await setup());
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function loadAccountStages() {
	const accounts = await t.run((ctx) => ctx.db.query("memberAccounts").collect());
	return accounts.map((account) => account.stage).sort();
}

describe("local IAM seed", () => {
	it("covers every account stage and can be run again without duplicates", async () => {
		stubLocalEnvironment();

		await t.mutation(internal.iam.localSeed.seed, {});
		const first = await loadAccountStages();
		await t.mutation(internal.iam.localSeed.seed, {});

		expect(new Set(first)).toEqual(
			new Set(["onboarding", "active", "offboarding", "offboarded", "cancelled"]),
		);
		expect(await loadAccountStages()).toEqual(first);
	});

	it("refuses to run outside local development", async () => {
		vi.stubEnv("CONVEX_CLOUD_URL", "https://example.convex.cloud");

		await expect(t.mutation(internal.iam.localSeed.seed, {})).rejects.toThrow(
			"Lokale testdata kan bare lages lokalt.",
		);
	});
});
