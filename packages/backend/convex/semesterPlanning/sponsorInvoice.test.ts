import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	grantRole,
	insertApplication,
	insertEvent,
	insertInternal,
	insertSemester,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import { cancelInvoice, findInvoice } from "../invoicing/schedule";
import { syncEventInvoice } from "./events";

async function createConfirmedFixture({ mainSponsor }: { mainSponsor: boolean }) {
	const { t, companyId } = await setup();
	await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 924773189, mainSponsor }));
	const editorUser = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editorUser._id, "editor");
	await insertInternal(t, editorUser._id, "Bedriftskontakt");
	const adminUser = await insertUser(t, "cfo@ifinavet.no");
	await grantRole(t, adminUser._id, "admin");
	const semesterId = await insertSemester(t, { status: "open", defaultEventStartTime: "16:15" });
	await t.run(async (ctx) => {
		for (const date of ["2027-02-09", "2027-02-16"]) {
			await ctx.db.insert("semesterDates", { semesterId, date });
		}
	});
	const applicationId = await insertApplication(t, semesterId, {
		status: "confirmed",
		assignedDate: "2027-02-09",
	});
	return {
		t,
		companyId,
		applicationId,
		adminId: adminUser._id,
		editor: asUser(t, editorUser),
		admin: asUser(t, adminUser),
	};
}

type Fixture = Awaited<ReturnType<typeof setup>>;

function insertNextSponsor(t: Fixture["t"], companyId: Fixture["companyId"]) {
	return t.run(async (ctx) => {
		const company = await ctx.db.get(companyId);
		if (!company) throw new Error("Missing company");
		return ctx.db.insert("companies", {
			name: "Next sponsor",
			description: "",
			mainSponsor: false,
			orgNumber: 987654321,
			logo: company.logo,
		});
	});
}

const createEvent = api.semesterPlanning.applications.mutations.createEvent;
const assignDate = api.semesterPlanning.applications.mutations.assignDate;

describe("invoices for planned events", () => {
	it("schedules an invoice when a company without a sponsor deal gets its event", async () => {
		const { t, applicationId, editor } = await createConfirmedFixture({ mainSponsor: false });
		await editor.mutation(createEvent, { applicationId });

		const invoice = await t.run((ctx) =>
			findInvoice(ctx, { kind: "companyApplication", applicationId }),
		);
		expect(invoice).toMatchObject({
			status: "pending",
			serviceAt: Date.parse("2027-02-09T15:15:00Z"),
		});
	});

	it("schedules no invoice for the main partner's event", async () => {
		const { t, applicationId, editor } = await createConfirmedFixture({ mainSponsor: true });
		await editor.mutation(createEvent, { applicationId });

		expect(await t.run((ctx) => ctx.db.query("invoices").collect())).toEqual([]);
	});

	it.each([
		{
			host: "a company without a sponsor deal",
			sponsor: { mainSponsor: false },
			expected: { status: "pending" },
		},
		{
			host: "a sponsor with an unknown start",
			sponsor: {
				mainSponsor: true,
				sponsorPeriods: [{ from: Date.parse("2027-03-01T00:00:00Z"), startUnknown: true }],
			},
			expected: { status: "pending" },
		},
		{
			host: "a sponsor whose deal covers the event",
			sponsor: {
				mainSponsor: true,
				sponsorPeriods: [{ from: Date.parse("2027-01-01T00:00:00Z") }],
			},
			expected: { status: "cancelled", cancelledForSponsor: true },
		},
	])(
		"starts over when $host gets a new event after giving up the date",
		async ({ sponsor, expected }) => {
			const { t, companyId, applicationId, editor } = await createConfirmedFixture({
				mainSponsor: false,
			});
			await editor.mutation(createEvent, { applicationId });
			const source = { kind: "companyApplication", applicationId } as const;
			await t.run(async (ctx) => {
				await cancelInvoice(ctx, source);
				await ctx.db.patch(applicationId, { eventId: undefined });
				await ctx.db.patch(companyId, sponsor);
			});

			await editor.mutation(createEvent, { applicationId });

			expect(await t.run((ctx) => findInvoice(ctx, source))).toMatchObject(expected);
		},
	);

	it("cancels a pending invoice when the event moves after the company became main partner", async () => {
		const { t, companyId, applicationId, editor, admin } = await createConfirmedFixture({
			mainSponsor: false,
		});
		await editor.mutation(createEvent, { applicationId });
		await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));

		await editor.mutation(assignDate, { applicationId, date: "2027-02-16" });

		const invoice = await t.run((ctx) =>
			findInvoice(ctx, { kind: "companyApplication", applicationId }),
		);
		expect(invoice?.status).toBe("cancelled");
		expect(
			await admin.query(api.invoicing.admin.list, {
				status: "pending",
				paginationOpts: { cursor: null, numItems: 10 },
			}),
		).toMatchObject({ page: [] });
	});

	it("upcoming sponsor event", async ({ onTestFinished }) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		onTestFinished(() => {
			vi.useRealTimers();
		});
		vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
		const { t, companyId, applicationId, editor, admin } = await createConfirmedFixture({
			mainSponsor: false,
		});
		await editor.mutation(createEvent, { applicationId });
		await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));
		const invoice = await t.run((ctx) =>
			findInvoice(ctx, { kind: "companyApplication", applicationId }),
		);
		if (!invoice) throw new Error("Expected invoice");

		expect(
			(await admin.query(api.invoicing.admin.get, { invoiceId: invoice._id }))?.preview,
		).toEqual({ kind: "cancel" });
		await expect(
			admin.mutation(api.invoicing.admin.markSent, { invoiceId: invoice._id }),
		).rejects.toThrow();
	});
});

describe("updateMainSponsor", () => {
	it("delivered event", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
			const { t, companyId, applicationId, editor, admin } = await createConfirmedFixture({
				mainSponsor: false,
			});
			await editor.mutation(createEvent, { applicationId });
			const invoice = await t.run((ctx) =>
				findInvoice(ctx, { kind: "companyApplication", applicationId }),
			);
			if (!invoice) throw new Error("Missing invoice");
			const args = { invoiceId: invoice._id };
			vi.setSystemTime(invoice.serviceAt + 1);
			const preview = (await admin.query(api.invoicing.admin.get, args))?.preview;
			expect(preview?.kind).toBe("ready");
			await admin.mutation(api.companies.mutations.updateMainSponsor, { companyId });
			expect((await admin.query(api.invoicing.admin.get, args))?.preview).toEqual(preview);
			await expect(editor.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow();
			await admin.mutation(api.invoicing.admin.markSent, args);
			expect((await admin.query(api.invoicing.admin.get, args))?.invoice.status).toBe("sent");
		} finally {
			vi.useRealTimers();
		}
	});

	it("second page", async () => {
		vi.useFakeTimers();
		try {
			vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
			const { t, companyId, applicationId, editor, admin } = await createConfirmedFixture({
				mainSponsor: false,
			});
			await editor.mutation(createEvent, { applicationId });
			for (let i = 0; i < 50; i++) await insertEvent(t, companyId);
			await admin.mutation(api.companies.mutations.updateMainSponsor, { companyId });
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			const invoice = await t.run((ctx) =>
				findInvoice(ctx, { kind: "companyApplication", applicationId }),
			);
			expect(invoice?.status).toBe("cancelled");
		} finally {
			vi.useRealTimers();
		}
	});

	describe("when an event starts before its page is reconciled", () => {
		async function createDeferredFixture() {
			vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
			const setup = await createConfirmedFixture({ mainSponsor: false });
			const { t, companyId, applicationId, editor, admin } = setup;
			await editor.mutation(createEvent, { applicationId });
			for (let i = 0; i < 50; i++) await insertEvent(t, companyId);
			await admin.mutation(api.companies.mutations.updateMainSponsor, { companyId });
			const source = { kind: "companyApplication", applicationId } as const;
			const lookup = () => t.run((ctx) => findInvoice(ctx, source));
			expect((await lookup())?.status).toBe("pending");
			return { ...setup, lookup };
		}
		beforeEach(() => {
			vi.useFakeTimers();
		});
		afterEach(() => {
			vi.useRealTimers();
		});

		const during = new Date("2027-02-10T00:00:00Z");

		it("keeps the exemption from when the sponsor changed", async () => {
			const { t, lookup } = await createDeferredFixture();
			vi.setSystemTime(during);
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
		});

		it("refuses to register the exempt invoice before its page is reconciled", async () => {
			const { admin, lookup } = await createDeferredFixture();
			vi.setSystemTime(during);
			const invoice = await lookup();
			if (!invoice) throw new Error("Expected invoice");
			const args = { invoiceId: invoice._id };
			expect((await admin.query(api.invoicing.admin.get, args))?.preview).toEqual({
				kind: "cancel",
			});
			await expect(admin.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow(
				"Fakturagrunnlaget må være komplett.",
			);
			expect((await lookup())?.status).toBe("pending");
		});

		it("keeps the exemption when the sponsor changes again before the page runs", async () => {
			const { t, companyId, admin, lookup } = await createDeferredFixture();
			vi.setSystemTime(during);
			const nextCompanyId = await insertNextSponsor(t, companyId);
			await admin.mutation(api.companies.mutations.updateMainSponsor, {
				companyId: nextCompanyId,
			});
			const invoice = await lookup();
			if (!invoice) throw new Error("Expected invoice");
			const args = { invoiceId: invoice._id };
			expect(invoice.status).toBe("pending");
			await expect(admin.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow(
				"Fakturagrunnlaget må være komplett.",
			);
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
			await expect(admin.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow(
				"Fakturagrunnlaget må være komplett.",
			);
		});
	});

	describe("when the sponsor was active before periods were recorded", () => {
		const update = api.companies.mutations.updateMainSponsor;
		const confirm = api.companies.mutations.confirmSponsorStart;
		const basis = "Avtale signert 01.08.2026";
		const AFTER_START = new Date("2027-02-10T00:00:00Z");

		async function createLegacyFixture() {
			vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
			const fixture = await createConfirmedFixture({ mainSponsor: false });
			const { t, companyId, applicationId, editor, admin } = fixture;
			await editor.mutation(createEvent, { applicationId });
			for (let i = 0; i < 50; i++) await insertEvent(t, companyId);
			await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));
			const lookup = async () => {
				const invoice = await t.run((ctx) =>
					findInvoice(ctx, { kind: "companyApplication", applicationId }),
				);
				if (!invoice) throw new Error("Expected invoice");
				return invoice;
			};
			const args = { invoiceId: (await lookup())._id };
			const expectPendingInvoice = async () => {
				expect((await lookup()).status).toBe("pending");
				expect(await admin.query(api.invoicing.admin.get, args)).toMatchObject({
					invoice: { issue: "Startdatoen for hovedsponsoravtalen er ikke bekreftet." },
					preview: { kind: "reconcile", company: { _id: companyId } },
				});
				await expect(admin.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow(
					"Startdatoen for hovedsponsoravtalen er ikke bekreftet.",
				);
			};
			return { ...fixture, args, lookup, expectPendingInvoice };
		}
		beforeEach(() => {
			vi.useFakeTimers();
		});
		afterEach(() => {
			vi.useRealTimers();
		});

		it("holds an invoice for an event that started before the sponsor was saved", async () => {
			const { t, companyId, editor, admin, lookup, expectPendingInvoice } =
				await createLegacyFixture();
			vi.setSystemTime(AFTER_START);
			await expectPendingInvoice();
			await admin.mutation(update, { companyId });
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			await expectPendingInvoice();

			await expect(
				editor.mutation(confirm, { companyId, startDate: "2026-08-01", basis }),
			).rejects.toThrow();
			for (const startDate of ["2027-02-30", "2027-02-11"]) {
				await expect(admin.mutation(confirm, { companyId, startDate, basis })).rejects.toThrow();
			}
			await expectPendingInvoice();
			await admin.mutation(confirm, { companyId, startDate: "2027-02-09", basis });
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
			await expect(
				admin.mutation(confirm, { companyId, startDate: "2027-02-08", basis }),
			).rejects.toThrow("allerede bekreftet");
		});

		it("rejects a start date without a basis and stores the basis with who and when", async () => {
			const { t, companyId, adminId, admin, expectPendingInvoice } = await createLegacyFixture();
			vi.setSystemTime(AFTER_START);
			const startDate = "2027-02-09";
			const loadSponsorPeriods = () =>
				t.run(async (ctx) => (await ctx.db.get(companyId))?.sponsorPeriods);

			await expect(admin.mutation(confirm, { companyId, startDate } as never)).rejects.toThrow(
				"basis",
			);
			for (const missing of ["", "   ", "ok"]) {
				await expect(
					admin.mutation(confirm, { companyId, startDate, basis: missing }),
				).rejects.toThrow("Oppgi hva startdatoen bygger på");
			}
			expect(await loadSponsorPeriods()).toBeNull();
			await expectPendingInvoice();

			await admin.mutation(confirm, { companyId, startDate, basis: ` ${basis} ` });
			const saved = [
				{
					from: Date.parse("2027-02-08T23:00:00Z"),
					confirmation: {
						basis,
						confirmedBy: adminId,
						confirmedAt: expect.closeTo(AFTER_START.getTime(), -2),
					},
				},
			];
			expect(await loadSponsorPeriods()).toEqual(saved);
			await admin.mutation(update, { companyId });
			expect(await loadSponsorPeriods()).toEqual(saved);
		});

		it("keeps holding it when the sponsor changes while pages are waiting", async () => {
			const { t, companyId, admin, lookup, expectPendingInvoice } = await createLegacyFixture();
			vi.setSystemTime(AFTER_START);
			await admin.mutation(update, { companyId });
			const nextCompanyId = await insertNextSponsor(t, companyId);
			await admin.mutation(update, { companyId: nextCompanyId });
			await expectPendingInvoice();
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			await expectPendingInvoice();
			await admin.mutation(confirm, { companyId, startDate: "2026-08-01", basis });
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
		});

		it("releases the invoice when the confirmed start is after the event", async () => {
			const { t, companyId, admin, args, lookup, expectPendingInvoice } =
				await createLegacyFixture();
			vi.setSystemTime(AFTER_START);
			await expectPendingInvoice();
			await admin.mutation(confirm, { companyId, startDate: "2027-02-10", basis });
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			await admin.mutation(api.invoicing.admin.markSent, args);
			expect((await lookup()).status).toBe("sent");
		});

		it.each(["missing", "exempt"] as const)(
			"bills an event before the confirmed start when its invoice was %s",
			async (before) => {
				const { t, companyId, applicationId, admin, args, lookup } = await createLegacyFixture();
				const source = { kind: "companyApplication", applicationId } as const;
				if (before === "missing") await t.run((ctx) => ctx.db.delete(args.invoiceId));
				else {
					await t.run(async (ctx) => {
						const application = await ctx.db.get(applicationId);
						if (!application) throw new Error("Expected application");
						await syncEventInvoice(ctx, application, companyId, Date.parse("2027-02-09T15:15:00Z"));
					});
					expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
				}
				vi.setSystemTime(AFTER_START);
				await admin.mutation(confirm, { companyId, startDate: "2027-02-10", basis });
				await t.finishAllScheduledFunctions(vi.runAllTimers);
				const invoice = await t.run((ctx) => findInvoice(ctx, source));
				expect(invoice).toMatchObject({ status: "pending" });
				expect(invoice?.cancelledForSponsor).toBeUndefined();
			},
		);

		it("offers the start date once an event cancelled for the sponsor is delivered", async () => {
			const { t, companyId, applicationId, admin, args, lookup } = await createLegacyFixture();
			await t.run(async (ctx) => {
				const application = await ctx.db.get(applicationId);
				if (!application) throw new Error("Expected application");
				await syncEventInvoice(ctx, application, companyId, Date.parse("2027-02-09T15:15:00Z"));
			});
			expect((await admin.query(api.invoicing.admin.get, args))?.preview).toEqual({
				kind: "cancel",
			});
			vi.setSystemTime(AFTER_START);
			expect(await admin.query(api.invoicing.admin.get, args)).toMatchObject({
				invoice: { status: "cancelled", cancelledForSponsor: true },
				preview: { kind: "reconcile", company: { _id: companyId } },
			});
			await expect(admin.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow(
				"Startdatoen for hovedsponsoravtalen er ikke bekreftet.",
			);

			await admin.mutation(confirm, { companyId, startDate: "2027-02-10", basis });
			expect((await admin.query(api.invoicing.admin.get, args))?.preview).toEqual({
				kind: "cancel",
			});
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect((await lookup()).status).toBe("pending");
			await admin.mutation(api.invoicing.admin.markSent, args);
			expect((await lookup()).status).toBe("sent");
		});

		it("keeps an invoice cancelled for the sponsor closed when the company is deleted", async () => {
			const { t, companyId, applicationId, admin, args, lookup } = await createLegacyFixture();
			const sync = () =>
				t.run(async (ctx) => {
					const application = await ctx.db.get(applicationId);
					if (!application) throw new Error("Expected application");
					await syncEventInvoice(ctx, application, companyId, Date.parse("2027-02-09T15:15:00Z"));
				});
			await sync();
			await admin.mutation(api.companies.mutations.remove, { id: companyId });
			await sync();
			expect(await lookup()).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
			expect((await admin.query(api.invoicing.admin.get, args))?.preview).toEqual({
				kind: "cancel",
			});
		});

		it("shows a blocked invoice when a past event is first recorded", async () => {
			const { t, applicationId, companyId, admin, args } = await createLegacyFixture();
			await t.run((ctx) => ctx.db.delete(args.invoiceId));
			vi.setSystemTime(AFTER_START);
			await t.run(async (ctx) => {
				const application = await ctx.db.get(applicationId);
				if (!application) throw new Error("Expected application");
				await syncEventInvoice(ctx, application, companyId, AFTER_START.getTime() - 86_400_000);
			});
			const invoice = await t.run((ctx) =>
				findInvoice(ctx, { kind: "companyApplication", applicationId }),
			);
			if (!invoice) throw new Error("Expected invoice");
			await expect(
				admin.mutation(api.invoicing.admin.markSent, { invoiceId: invoice._id }),
			).rejects.toThrow("Startdatoen for hovedsponsoravtalen er ikke bekreftet.");
		});

		it("keeps the invoice blocked when the company is deleted before it is settled", async () => {
			const { t, companyId, applicationId, admin, args, lookup } = await createLegacyFixture();
			vi.setSystemTime(AFTER_START);
			await admin.mutation(update, { companyId });
			await admin.mutation(api.companies.mutations.remove, { id: companyId });
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			expect((await admin.query(api.invoicing.admin.get, args))?.preview).toEqual({
				kind: "fail",
				error: "Fant ikke bedriften som holdt arrangementet.",
			});
			await expect(admin.mutation(api.invoicing.admin.markSent, args)).rejects.toThrow();
			expect((await lookup()).status).toBe("pending");

			await admin.mutation(api.invoicing.admin.cancel, args);
			await t.run(async (ctx) => {
				const application = await ctx.db.get(applicationId);
				if (!application) throw new Error("Expected application");
				await syncEventInvoice(ctx, application, companyId, AFTER_START.getTime());
			});
			expect((await lookup()).status).toBe("cancelled");
		});
	});

	it("cancels leftover pending invoices when the current sponsor is saved again", async ({
		onTestFinished,
	}) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		onTestFinished(() => {
			vi.useRealTimers();
		});
		vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
		const { t, companyId, applicationId, editor, admin } = await createConfirmedFixture({
			mainSponsor: false,
		});
		await editor.mutation(createEvent, { applicationId });
		await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));
		await admin.mutation(api.companies.mutations.updateMainSponsor, { companyId });
		const invoice = await t.run((ctx) =>
			findInvoice(ctx, { kind: "companyApplication", applicationId }),
		);
		expect(invoice).toMatchObject({ status: "cancelled", cancelledForSponsor: true });
	});

	it.each(["missing", "pending", "sent", "cancelled", "past"] as const)("%s", async (state) => {
		vi.useFakeTimers({ toFake: ["Date"] });
		try {
			vi.setSystemTime(new Date("2027-01-02T00:00:00Z"));
			const { t, companyId, applicationId, editor, admin } = await createConfirmedFixture({
				mainSponsor: state === "missing" || state === "past",
			});
			await editor.mutation(createEvent, { applicationId });
			const source = { kind: "companyApplication", applicationId } as const;
			const lookup = () => t.run((ctx) => findInvoice(ctx, source));
			const nextCompanyId = await insertNextSponsor(t, companyId);
			const invoice = await lookup();
			if (state === "past") vi.setSystemTime(new Date("2027-02-10T00:00:00Z"));
			if (state === "sent" || state === "cancelled") {
				if (!invoice) throw new Error("Missing invoice");
				if (state === "sent") await t.run((ctx) => ctx.db.patch(invoice._id, { status: "sent" }));
				else await admin.mutation(api.invoicing.admin.cancel, { invoiceId: invoice._id });
			}
			const update = api.companies.mutations.updateMainSponsor;
			await expect(editor.mutation(update, { companyId: nextCompanyId })).rejects.toThrow();
			if (state !== "missing" && state !== "past") {
				await admin.mutation(update, { companyId });
				expect((await lookup())?.status).toBe(state === "sent" ? "sent" : "cancelled");
			}
			await admin.mutation(update, { companyId: nextCompanyId });
			if (state === "past") expect(await lookup()).toBeNull();
			else
				expect(await lookup()).toMatchObject({
					status: state === "missing" ? "pending" : state,
					serviceAt: Date.parse("2027-02-09T15:15:00Z"),
				});
		} finally {
			vi.useRealTimers();
		}
	});
});
