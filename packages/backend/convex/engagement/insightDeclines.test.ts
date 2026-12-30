import { countDeclines, DECLINE_REASON_START, sumDeclines } from "@workspace/shared/insight";
import { DECLINE_REASONS, type DeclineReason } from "@workspace/shared/semester/labels";
import { DAY_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import {
	getProductId,
	insertApplication,
	insertSemester,
	insertUser,
	setupAdminAndEditor,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { MAX_DECLINES } from "./insight";

const NOW = DECLINE_REASON_START + 7 * DAY_MS;
const NO_REASONS = { date: 0, price: 0, no_capacity: 0, other: 0 };

type OfferInput = {
	status?: Doc<"companyApplicationOffers">["status"];
	reason?: DeclineReason;
	at?: number;
};

async function setupPlan() {
	const { t, admin } = await setupAdminAndEditor();
	const semesterId = await insertSemester(t);
	const productId = await getProductId(t, "regularEvent");
	const sentBy = (await insertUser(t, "sender@example.test"))._id;
	const addOffer = (
		applicationId: Id<"companyApplications">,
		{ status = "declined", reason, at = NOW }: OfferInput = {},
		copies = 1,
	) =>
		t.run(async (ctx) => {
			for (let copy = 0; copy < copies; copy += 1) {
				await ctx.db.insert("companyApplicationOffers", {
					applicationId,
					date: "2027-02-02",
					productId,
					maxStudents: 40,
					linkToken: "t",
					sentAt: at,
					sentBy,
					status,
					...(status === "declined" ? { respondedAt: at } : {}),
					...(reason ? { declineReason: reason } : {}),
				});
			}
		});
	const readRevenue = () => admin.query(api.engagement.insight.revenue, { now: NOW });
	const readDeclines = async () => (await readRevenue()).declines.semesters;
	return { t, semesterId, addOffer, readDeclines, readRevenue };
}

describe("decline reasons per semester", () => {
	it("counts every reason and keeps declines without one apart from other", async () => {
		const { t, semesterId, addOffer, readDeclines } = await setupPlan();
		const reasons = [...DECLINE_REASONS, "price" as const, undefined];
		for (const [index, reason] of reasons.entries()) {
			const orgNumber = String(900_000_000 + index);
			await addOffer(await insertApplication(t, semesterId, { orgNumber, status: "declined" }), {
				reason,
			});
		}
		expect(await readDeclines()).toEqual([
			{
				code: "V27",
				reasons: { date: 1, price: 2, no_capacity: 1, other: 1 },
				withoutReason: 1,
				beforeReasons: 0,
			},
		]);
	});

	it("counts a company once across several offers and applications, with its latest reason", async () => {
		const { t, semesterId, addOffer, readDeclines } = await setupPlan();
		const first = await insertApplication(t, semesterId, { orgNumber: "900000000" });
		const second = await insertApplication(t, semesterId, { orgNumber: "900000000" });
		await addOffer(first, { reason: "date", at: NOW - 3 * DAY_MS });
		await addOffer(second, { reason: "price", at: NOW - 2 * DAY_MS });
		await addOffer(first, { at: NOW - DAY_MS });
		expect(await readDeclines()).toEqual([
			{
				code: "V27",
				reasons: { ...NO_REASONS, price: 1 },
				withoutReason: 0,
				beforeReasons: 0,
			},
		]);
	});

	it("keeps a decline when the company later accepts another offer", async () => {
		const { t, semesterId, addOffer, readDeclines } = await setupPlan();
		const applicationId = await insertApplication(t, semesterId, { status: "confirmed" });
		await addOffer(applicationId, { reason: "date", at: NOW - DAY_MS });
		await addOffer(applicationId, { status: "accepted" });
		expect(sumDeclines(await readDeclines()).reasons).toEqual({ ...NO_REASONS, date: 1 });
	});

	it("puts a decline in the semester the offer was for and marks those from before reasons were stored", async () => {
		const { t, semesterId, addOffer, readDeclines } = await setupPlan();
		const autumnId = await insertSemester(t, { year: 2026, term: "autumn" });
		await addOffer(await insertApplication(t, semesterId), { reason: "price" });
		await addOffer(await insertApplication(t, autumnId), { at: DECLINE_REASON_START - 1 });
		const declines = await readDeclines();
		expect(declines).toHaveLength(2);
		expect(declines).toContainEqual({
			code: "H26",
			reasons: NO_REASONS,
			withoutReason: 1,
			beforeReasons: 1,
		});
	});

	it.each([
		{ newer: 500, codes: ["H26", "V27"], complete: true },
		{ newer: 501, codes: ["H26", "V27"], complete: true },
		{ newer: MAX_DECLINES - 1, codes: ["H26", "V27"], complete: true },
		{ newer: MAX_DECLINES, codes: ["V27"], complete: false },
	])(
		"keeps an older semester behind $newer newer declines, or says it is incomplete",
		async ({ newer, codes, complete }) => {
			const { t, semesterId, addOffer, readRevenue } = await setupPlan();
			const autumnId = await insertSemester(t, { year: 2026, term: "autumn" });
			const older = await insertApplication(t, autumnId, { orgNumber: "900000001" });
			const busy = await insertApplication(t, semesterId, { orgNumber: "900000002" });
			await addOffer(older, { reason: "date", at: NOW - DAY_MS });
			await addOffer(busy, { reason: "price" }, newer);
			const { declines } = await readRevenue();
			expect(declines.semesters.map(({ code }) => code)).toEqual(codes);
			expect(declines.semesters.at(-1)?.reasons).toEqual({ ...NO_REASONS, price: 1 });
			expect(declines.complete).toBe(complete);
		},
	);

	it.each([19, 20, 21])("keeps a reason given before %i declines without one", async (newer) => {
		const { t, semesterId, addOffer, readDeclines } = await setupPlan();
		const applicationId = await insertApplication(t, semesterId);
		await addOffer(applicationId, { reason: "price", at: NOW - DAY_MS });
		await addOffer(applicationId, {}, newer);
		expect(sumDeclines(await readDeclines()).reasons).toEqual({ ...NO_REASONS, price: 1 });
	});

	it("counts declines for a semester later than the next one", async () => {
		const { t, addOffer, readDeclines } = await setupPlan();
		const autumnId = await insertSemester(t, { year: 2027, term: "autumn" });
		await addOffer(await insertApplication(t, autumnId), { reason: "date" });
		expect((await readDeclines()).map(({ code }) => code)).toEqual(["H27"]);
	});

	it("reports nothing for a semester where no offer was declined", async () => {
		const { t, semesterId, addOffer, readDeclines } = await setupPlan();
		for (const status of ["pending", "accepted", "new_date_requested", "superseded"] as const) {
			await addOffer(await insertApplication(t, semesterId), { status });
		}
		expect(await readDeclines()).toEqual([]);
	});

	it("returns totals only", async () => {
		const { t, semesterId, addOffer, readDeclines } = await setupPlan();
		await addOffer(await insertApplication(t, semesterId), { reason: "price" });
		const [entry] = await readDeclines();
		expect(Object.keys(entry ?? {}).sort()).toEqual([
			"beforeReasons",
			"code",
			"reasons",
			"withoutReason",
		]);
	});
});

describe("countDeclines", () => {
	it("counts the same company once in each semester", () => {
		const decline = { orgNumber: "900000000", at: NOW, reason: "price" as const };
		const declines = countDeclines([
			{ ...decline, code: "H26" },
			{ ...decline, code: "V27" },
		]);
		expect(declines.map((entry) => [entry.code, entry.reasons.price])).toEqual([
			["H26", 1],
			["V27", 1],
		]);
		expect(sumDeclines(declines).reasons.price).toBe(2);
	});
});
