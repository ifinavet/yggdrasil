import { calculateSalesTotals } from "@workspace/shared/products";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import {
	insertEvent,
	insertRegistration,
	insertUser,
	setupAdminAndEditor,
} from "../../test/fixtures";
import { api } from "../_generated/api";

const parseTime = Date.parse;
const product = {
	name: "Product",
	shortDescription: "",
	longDescription: "",
	category: "event" as const,
	unitPriceOre: 3000000,
	vatRate: 25,
	active: true,
	sortOrder: 0,
};

describe("analytics history regressions", () => {
	it("preserves earlier pace points when a seated participant cancels", async () => {
		const { t, admin, companyId } = await setupAdminAndEditor();
		const opens = parseTime("2026-09-01T00:00Z"),
			start = parseTime("2026-09-11T00:00Z"),
			now = parseTime("2026-09-09T00:00Z");
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: opens,
			eventStart: start,
		});
		const user = await insertUser(t, "pace@example.test");
		const registrationId = await insertRegistration(
			t,
			eventId,
			user._id,
			"registered",
			opens + 1000,
		);
		await t.run((ctx) =>
			ctx.db.insert("registrationLog", {
				eventId,
				userId: user._id,
				change: "registered",
				at: opens + 1000,
			}),
		);
		const initialCurve = await admin.query(api.engagement.queries.paceCurve, { eventId, now });
		expect(initialCurve?.points.find((p) => p.progress === 0.5)?.actual).toBe(1);
		await t.run(async (ctx) => {
			await ctx.db.delete(registrationId);
			await ctx.db.insert("registrationLog", {
				eventId,
				userId: user._id,
				change: "unregistered",
				fromStatus: "registered",
				at: now - 1000,
			});
		});
		const updatedCurve = await admin.query(api.engagement.queries.paceCurve, { eventId, now });
		expect(updatedCurve?.points.find((p) => p.progress === 0.5)?.actual).toBe(1);
		expect(updatedCurve?.points.at(-1)?.actual).toBeNull();
		expect(updatedCurve?.points.find((p) => p.progress === 0.8)?.actual).toBe(0);
	});

	it("preserves the first time to full after a seat replacement", async () => {
		const { t, admin, companyId } = await setupAdminAndEditor();
		const opens = parseTime("2026-09-01T00:00Z");
		const eventId = await insertEvent(t, companyId, {
			registrationOpens: opens,
			eventStart: opens + DAY_MS,
			participationLimit: 1,
		});
		const user = await insertUser(t, "full@example.test");
		await insertRegistration(t, eventId, user._id, "registered", opens + 10 * HOUR_MS);
		await t.run(async (ctx) => {
			await ctx.db.insert("registrationLog", {
				eventId,
				userId: user._id,
				change: "registered",
				at: opens + MINUTE_MS,
			});
			await ctx.db.insert("registrationLog", {
				eventId,
				userId: user._id,
				change: "unregistered",
				fromStatus: "registered",
				at: opens + 7200000,
			});
			await ctx.db.insert("registrationLog", {
				eventId,
				userId: user._id,
				change: "registered",
				at: opens + 10 * HOUR_MS,
			});
		});
		const upcoming = await admin.query(api.engagement.queries.upcoming, { now: opens + 36001000 });
		expect(upcoming.events[0]?.status).toEqual({ kind: "full", minutesToFull: 1 });
	});

	it("excludes sponsor listing revenue and retains the original publication semester", async () => {
		const { t, admin, companyId } = await setupAdminAndEditor();
		const productId = await t.run((ctx) =>
			ctx.db.insert("products", {
				...product,
				category: "job_listing",
				volumeTiers: [{ quantity: 1, totalPriceOre: 300000 }],
			}),
		);
		await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));
		const id = await t.run((ctx) =>
			ctx.db.insert("jobListings", {
				title: "Ad",
				teaser: "Ad",
				description: "Ad",
				applicationUrl: "",
				contactIds: [],
				type: "Fulltid",
				company: companyId,
				published: true,
				publishedAt: parseTime("2026-09-01T00:00Z"),
				deadline: parseTime("2026-11-01T00:00Z"),
				product: { productId, name: "Product" },
			}),
		);
		expect(await admin.query(api.products.stats.sales, {})).toMatchObject([
			{ semester: "høst", year: 2026, revenueOre: 0, excluded: false },
		]);
		await t.run((ctx) => ctx.db.patch(id, { deadline: parseTime("2027-02-01T00:00Z") }));
		expect(await admin.query(api.products.stats.sales, {})).toMatchObject([
			{ semester: "høst", year: 2026, revenueOre: 0 },
		]);
	});

	it("retains event sale provenance when its catalogue category changes", async () => {
		const { t, admin, companyId } = await setupAdminAndEditor();
		const productId = await t.run((ctx) => ctx.db.insert("products", product));
		await insertEvent(t, companyId, {
			product: { productId, name: "Product", unitPriceOre: product.unitPriceOre },
		});
		await insertEvent(t, companyId, {
			externalEvent: true,
			product: { productId, name: "Product", unitPriceOre: product.unitPriceOre },
		});
		const initialSales = await admin.query(api.products.stats.sales, {});
		expect(initialSales.map(({ category }) => category).sort()).toEqual([
			"event",
			"external_event",
		]);
		expect(calculateSalesTotals(initialSales)).toMatchObject({
			eventsSold: 2,
			jobListings: 0,
		});
		await admin.mutation(api.products.mutations.update, {
			id: productId,
			name: "Product",
			shortDescription: "",
			longDescription: "",
			category: "job_listing",
			vatRate: 25,
			volumeTiers: [{ quantity: 1, totalPriceOre: 300000 }],
		});
		const changedSales = await admin.query(api.products.stats.sales, {});
		expect(changedSales.map(({ category }) => category).sort()).toEqual([
			"event",
			"external_event",
		]);
		expect(calculateSalesTotals(changedSales)).toMatchObject({
			eventsSold: 2,
			jobListings: 0,
		});
	});
});
