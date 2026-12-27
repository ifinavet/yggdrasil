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
import type { Doc } from "../_generated/dataModel";
import { resolveInvoice } from "../invoicing/details";
import { invoiceFor } from "../invoicing/schedule";

const COMPLETE = { address: "Storgata 1", email: "ny@fjordkode.no", reference: "Kari" };
const ON_FILE = { address: "Gamleveien 2", email: "post@fjordkode.no", reference: "Ola" };

const { createEvent, updateDetails } = api.semesterPlanning.applications.mutations;

async function eventWith(
	billing: Doc<"companyApplications">["billing"],
	onFile?: Doc<"companies">["billing"],
) {
	const { t, companyId } = await setup();
	await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: 924773189, billing: onFile }));
	const user = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, user._id, "editor");
	await insertInternal(t, user._id, "Bedriftskontakt");
	const semesterId = await insertSemester(t, { status: "open", defaultEventStartTime: "16:15" });
	const date = "2027-02-09";
	await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date }));
	const applicationId = await insertApplication(t, semesterId, {
		status: "confirmed",
		assignedDate: date,
		billing,
	});
	const editor = asUser(t, user);
	await editor.mutation(createEvent, { applicationId });
	const invoice = () =>
		t.run(async (ctx) => {
			const row = await invoiceFor(ctx, { kind: "companyApplication", applicationId });
			const resolved = row && (await resolveInvoice(ctx, row));
			return resolved?.kind === "ready" ? resolved.details : null;
		});
	const saved = () => t.run(async (ctx) => (await ctx.db.get(companyId))?.billing);
	return { applicationId, editor, invoice, saved };
}

describe("billing details", () => {
	it.each([
		{ case: "application only", own: COMPLETE, onFile: undefined, used: COMPLETE, kept: COMPLETE },
		{ case: "company only", own: {}, onFile: ON_FILE, used: ON_FILE, kept: ON_FILE },
		{ case: "both", own: COMPLETE, onFile: ON_FILE, used: COMPLETE, kept: COMPLETE },
		{
			case: "older free text",
			own: { email: "a@fjordkode.no", details: "Merk PO-1" },
			onFile: ON_FILE,
			used: { address: "Merk PO-1", email: "a@fjordkode.no", reference: undefined },
			kept: ON_FILE,
		},
	])("$case", async ({ own, onFile, used, kept }) => {
		const { invoice, saved } = await eventWith({ ...own, ehfInvoice: true }, onFile);
		expect(await saved()).toEqual(kept);
		const details = await invoice();
		expect(details?.customer).toMatchObject({
			email: used.email,
			billingDetails: used.address,
			ehfInvoice: true,
		});
		expect(details?.yourReference).toBe(used.reference);
	});

	it("saves later corrections on the company", async () => {
		const { applicationId, editor, saved } = await eventWith({}, ON_FILE);
		await editor.mutation(updateDetails, { applicationId, details: { maxStudents: 30 } });
		expect(await saved()).toEqual(ON_FILE);

		await editor.mutation(updateDetails, { applicationId, details: { billing: COMPLETE } });
		expect(await saved()).toEqual(COMPLETE);
	});
});
