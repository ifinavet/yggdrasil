import { countDeclines, DECLINE_REASONS_FROM, sumDeclines } from "@workspace/shared/insight";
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

const NOW = DECLINE_REASONS_FROM + 7 * DAY_MS;
const NO_REASONS = { date: 0, price: 0, no_capacity: 0, other: 0 };

type OfferInput = {
	status?: Doc<"companyApplicationOffers">["status"];
	reason?: DeclineReason;
	at?: number;
};

async function planSetup() {
	const { t, admin } = await setupAdminAndEditor();
	const semesterId = await insertSemester(t);
	const productId = await getProductId(t, "regularEvent");
	const sentBy = (await insertUser(t, "sender@example.test"))._id;
	const addOffer = (
		applicationId: Id<"companyApplications">,
		{ status = "declined", reason, at = NOW }: OfferInput = {},
	) =>
		t.run((ctx) =>
			ctx.db.insert("companyApplicationOffers", {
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
			}),
		);
	const readDeclines = async () =>
		(await admin.query(api.engagement.insight.revenue, { now: NOW })).declines;
	return { t, semesterId, addOffer, readDeclines };
}

describe("decline reasons per semester", () => {
	it("counts every reason and keeps declines without one apart from other", async () => {
		const { t, semesterId, addOffer, readDeclines } = await planSetup();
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
		const { t, semesterId, addOffer, readDeclines } = await planSetup();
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
		const { t, semesterId, addOffer, readDeclines } = await planSetup();
		const applicationId = await insertApplication(t, semesterId, { status: "confirmed" });
		await addOffer(applicationId, { reason: "date", at: NOW - DAY_MS });
		await addOffer(applicationId, { status: "accepted" });
		expect(sumDeclines(await readDeclines()).reasons).toEqual({ ...NO_REASONS, date: 1 });
	});

	it("puts a decline in the semester the offer was for and marks those from before reasons were stored", async () => {
		const { t, semesterId, addOffer, readDeclines } = await planSetup();
		const autumnId = await insertSemester(t, { year: 2026, term: "autumn" });
		await addOffer(await insertApplication(t, semesterId), { reason: "price" });
		await addOffer(await insertApplication(t, autumnId), { at: DECLINE_REASONS_FROM - 1 });
		const declines = await readDeclines();
		expect(declines).toHaveLength(2);
		expect(declines).toContainEqual({
			code: "H26",
			reasons: NO_REASONS,
			withoutReason: 1,
			beforeReasons: 1,
		});
	});

	it.each([500, 501])(
		"keeps an older semester when one company has %i newer declines",
		async (newer) => {
			const { t, semesterId, addOffer, readDeclines } = await planSetup();
			const autumnId = await insertSemester(t, { year: 2026, term: "autumn" });
			const older = await insertApplication(t, autumnId, { orgNumber: "900000001" });
			await addOffer(older, { reason: "date", at: NOW - DAY_MS });
			const busy = await insertApplication(t, semesterId, { orgNumber: "900000002" });
			for (let index = 1; index < newer; index += 1) await addOffer(busy, { reason: "price" });
			await addOffer(busy, { reason: "other", at: NOW + 1 });
			const declines = await readDeclines();
			expect(declines.map(({ code, reasons }) => ({ code, reasons }))).toEqual([
				{ code: "H26", reasons: { ...NO_REASONS, date: 1 } },
				{ code: "V27", reasons: { ...NO_REASONS, other: 1 } },
			]);
		},
	);

	it.each([19, 20, 21])(
		"keeps the last recorded reason behind %i newer declines without one",
		async (newer) => {
			const { t, semesterId, addOffer, readDeclines } = await planSetup();
			const applicationId = await insertApplication(t, semesterId);
			await addOffer(applicationId, { reason: "date", at: NOW - 2 * DAY_MS });
			await addOffer(applicationId, { reason: "price", at: NOW - DAY_MS });
			for (let index = 0; index < newer; index += 1) {
				await addOffer(applicationId, { at: NOW + index });
			}
			expect(await readDeclines()).toEqual([
				{
					code: "V27",
					reasons: { ...NO_REASONS, price: 1 },
					withoutReason: 0,
					beforeReasons: 0,
				},
			]);
		},
	);

	it("reports nothing for a semester where no offer was declined", async () => {
		const { t, semesterId, addOffer, readDeclines } = await planSetup();
		for (const status of ["pending", "accepted", "new_date_requested", "superseded"] as const) {
			await addOffer(await insertApplication(t, semesterId), { status });
		}
		expect(await readDeclines()).toEqual([]);
	});

	it("returns totals only", async () => {
		const { t, semesterId, addOffer, readDeclines } = await planSetup();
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
