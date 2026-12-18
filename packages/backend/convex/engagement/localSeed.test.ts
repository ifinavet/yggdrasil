import { DAY_MS, MINUTE_MS } from "@workspace/shared/time";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getProductId, insertEvent, setup } from "../../test/fixtures";
import { internal } from "../_generated/api";
import { toProductSnapshot } from "../products/sales";

afterEach(() => {
	vi.unstubAllEnvs();
});

function runLocally() {
	vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
	vi.stubEnv("APP_ENV", "local");
}

describe("local engagement seed", () => {
	it("refuses to seed companies when a standard product is missing from the catalog", async () => {
		runLocally();
		const { t } = await setup();
		const productId = await getProductId(t, "regularEvent");
		await t.run((ctx) => ctx.db.patch(productId, { name: "Omdøpt presentasjon" }));
		const before = await t.run((ctx) => ctx.db.query("companies").collect());

		await expect(
			t.mutation(internal.engagement.localSeed.insertFoundation, { logoIds: [] }),
		).rejects.toThrow("Missing product");
		expect(await t.run((ctx) => ctx.db.query("companies").collect())).toHaveLength(before.length);
	});

	it("invoices priced events in the open semester but not the main sponsor's", async () => {
		runLocally();
		const { t, companyId } = await setup();
		const now = Date.now();
		const productId = await getProductId(t, "regularEvent");
		const product = await t.run(async (ctx) => {
			const stored = await ctx.db.get(productId);
			return toProductSnapshot(stored as NonNullable<typeof stored>);
		});
		const sponsorId = await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			const { _id, _creationTime, ...fields } = company as NonNullable<typeof company>;
			return await ctx.db.insert("companies", {
				...fields,
				orgNumber: 987654321,
				name: "Hovedsamarbeidspartner",
				mainSponsor: true,
			});
		});
		const timing = { eventStart: now - MINUTE_MS, registrationOpens: now - DAY_MS, product };
		const ordinary = await insertEvent(t, companyId, timing);
		await insertEvent(t, sponsorId, timing);

		await t.mutation(internal.engagement.localSeed.insertSalesAndPrikker, { now });

		const applications = await t.run((ctx) => ctx.db.query("companyApplications").collect());
		expect(applications.map((application) => application.eventId)).toEqual([ordinary]);
		expect(await t.run((ctx) => ctx.db.query("invoices").collect())).toHaveLength(1);
	});
});
