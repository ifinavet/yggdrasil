import { describe, expect, it } from "vitest";
import {
	asUser,
	grantRole,
	insertApplication,
	insertInternal,
	insertSemester,
	insertUser,
	setup,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import { invoiceFor } from "../invoicing/schedule";

async function confirmedApplicationSetup({ mainSponsor }: { mainSponsor: boolean }) {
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
		editor: asUser(t, editorUser),
		admin: asUser(t, adminUser),
	};
}

const createEvent = api.semesterPlanning.applications.mutations.createEvent;
const assignDate = api.semesterPlanning.applications.mutations.assignDate;

describe("invoices for planned events", () => {
	it("schedules an invoice when a company without a sponsor deal gets its event", async () => {
		const { t, applicationId, editor } = await confirmedApplicationSetup({ mainSponsor: false });
		await editor.mutation(createEvent, { applicationId });

		const invoice = await t.run((ctx) =>
			invoiceFor(ctx, { kind: "companyApplication", applicationId }),
		);
		expect(invoice).toMatchObject({
			status: "pending",
			serviceAt: Date.parse("2027-02-09T15:15:00Z"),
		});
	});

	it("schedules no invoice for the main partner's event", async () => {
		const { t, applicationId, editor } = await confirmedApplicationSetup({ mainSponsor: true });
		await editor.mutation(createEvent, { applicationId });

		expect(await t.run((ctx) => ctx.db.query("invoices").collect())).toEqual([]);
	});

	it("cancels a pending invoice when the event moves after the company became main partner", async () => {
		const { t, companyId, applicationId, editor, admin } = await confirmedApplicationSetup({
			mainSponsor: false,
		});
		await editor.mutation(createEvent, { applicationId });
		await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));

		await editor.mutation(assignDate, { applicationId, date: "2027-02-16" });

		const invoice = await t.run((ctx) =>
			invoiceFor(ctx, { kind: "companyApplication", applicationId }),
		);
		expect(invoice?.status).toBe("cancelled");
		expect(
			await admin.query(api.invoicing.admin.list, {
				status: "pending",
				paginationOpts: { cursor: null, numItems: 10 },
			}),
		).toMatchObject({ page: [] });
	});

	it("cannot mark a pending invoice sent once the company is main partner", async () => {
		const { t, companyId, applicationId, editor, admin } = await confirmedApplicationSetup({
			mainSponsor: false,
		});
		await editor.mutation(createEvent, { applicationId });
		await t.run((ctx) => ctx.db.patch(companyId, { mainSponsor: true }));
		const invoice = await t.run((ctx) =>
			invoiceFor(ctx, { kind: "companyApplication", applicationId }),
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
