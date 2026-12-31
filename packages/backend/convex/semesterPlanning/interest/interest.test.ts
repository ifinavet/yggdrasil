import { type EmailId, Resend, type SendEmailOptions } from "@convex-dev/resend";
import { HUGIN_URL } from "@workspace/shared/constants";
import { describe, expect, it, vi } from "vitest";
import {
	asUser,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertSemester,
	insertUser,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { listAll } from "../../../test/mail";
import { api, internal } from "../../_generated/api";

const register = api.semesterPlanning.interest.mutations.register;

async function loadScheduledEmails(t: TestBackend) {
	const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").take(20));
	return scheduled
		.filter(({ name }) => name.includes("interest/emails"))
		.map(({ args }) => args[0]);
}

describe("register", () => {
	it("leaves Navet's own notice out of the log", async () => {
		const { t } = await setup();
		vi.useFakeTimers();
		const send = vi.spyOn(Resend.prototype, "sendEmail").mockResolvedValue("email" as EmailId);
		await t.mutation(register, { companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" });
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		expect(send).toHaveBeenCalledOnce();
		expect(await listAll(t, "emails")).toEqual([]);
		send.mockRestore();
		vi.useRealTimers();
	});

	it("emails Navet the company's name and trimmed email", async () => {
		const { t } = await setup();

		await t.mutation(register, { companyName: " Fjordkode AS ", email: " ingrid@fjordkode.no " });

		expect(await loadScheduledEmails(t)).toEqual([
			{ companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" },
		]);
	});

	it("company history", async () => {
		const { t } = await setup();

		await t.mutation(register, { companyName: " Fjordkode AS ", email: " ingrid@fjordkode.no " });

		const stored = await t.run((ctx) => ctx.db.query("companyInterestHistory").collect());
		expect(stored).toHaveLength(1);
		expect(stored[0]).toMatchObject({ companyName: "Fjordkode AS" });
		expect(stored[0]).not.toHaveProperty("email");
		expect(await loadScheduledEmails(t)).toEqual([
			{ companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" },
		]);
	});

	it("refuses a missing name or an invalid email", async () => {
		const { t } = await setup();

		expect(
			await getRefusalMessage(t.mutation(register, { companyName: " ", email: "a@b.no" })),
		).toBe("Skriv navnet på bedriften.");
		expect(
			await getRefusalMessage(t.mutation(register, { companyName: "Fjordkode", email: "ingrid" })),
		).toBe("Skriv en gyldig e-postadresse.");
		expect(await loadScheduledEmails(t)).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("companyInterestHistory").collect())).toEqual([]);
	});

	it("answers a filled-in honeypot like a success and sends nothing", async () => {
		const { t } = await setup();

		await t.mutation(register, {
			companyName: "Fjordkode",
			email: "bot@example.com",
			website: "https://spam.example",
		});

		expect(await loadScheduledEmails(t)).toEqual([]);
		expect(await t.run((ctx) => ctx.db.query("companyInterestHistory").collect())).toEqual([]);
	});

	it("limits how often one email address can ask", async () => {
		const { t } = await setup();
		const answers = { companyName: "Fjordkode", email: "Ingrid@fjordkode.no" };
		for (let sent = 0; sent < 3; sent++) await t.mutation(register, answers);

		expect(
			await getRefusalMessage(t.mutation(register, { ...answers, email: "ingrid@fjordkode.no" })),
		).toBe("Det har kommet mange henvendelser på kort tid. Vent litt, og prøv igjen om en stund.");
		expect(await loadScheduledEmails(t)).toHaveLength(3);
	});

	it("caps requests per day", async () => {
		const { t } = await setup();
		for (let sent = 0; sent < 20; sent++) {
			await t.mutation(register, { companyName: "Fjordkode", email: `ingrid${sent}@fjordkode.no` });
		}

		expect(
			await getRefusalMessage(
				t.mutation(register, { companyName: "Fjordkode", email: "ola@fjordkode.no" }),
			),
		).toBe("Det har kommet mange henvendelser på kort tid. Vent litt, og prøv igjen om en stund.");
	});
});

describe("list", () => {
	const list = api.semesterPlanning.interest.queries.list;

	async function createPlannerClient(t: TestBackend, position: string, role: "admin" | "internal") {
		const user = await insertUser(t, `${position}-${role}@ifinavet.no`);
		await grantRole(t, user._id, role);
		await insertInternal(t, user._id, position);
		return asUser(t, user);
	}

	it.each([
		["same name", "Fjordkode AS", true],
		["other casing and no company form", " fjordkode ", true],
		["longer name", "Fjordkode Norge AS", false],
	])("company with %s", async (_case, companyName, matched) => {
		const { t, companyId } = await setup();
		await t.run((ctx) => ctx.db.patch(companyId, { name: "Fjordkode AS" }));
		await t.mutation(register, { companyName, email: "ingrid@fjordkode.no" });

		const [row] = await (await createPlannerClient(t, "Leder", "admin")).query(list, {});
		expect(row).toMatchObject({
			companyName: companyName.trim(),
			email: "ingrid@fjordkode.no",
			companyId: matched ? companyId : null,
		});
	});

	it("leaves two companies with the same name unmatched", async () => {
		const { t, companyId } = await setup();
		await t.run(async (ctx) => {
			const company = await ctx.db.get(companyId);
			if (!company) throw new Error("Missing company");
			const { _id, _creationTime, ...fields } = company;
			await ctx.db.patch(companyId, { name: "Fjordkode" });
			await ctx.db.insert("companies", { ...fields, name: "Fjordkode AS", orgNumber: 1 });
		});
		await t.mutation(register, { companyName: "Fjordkode", email: "ingrid@fjordkode.no" });

		const [row] = await (await createPlannerClient(t, "Leder", "admin")).query(list, {});
		expect(row?.companyId).toBeNull();
	});

	it("keeps the company link for admins", async () => {
		const { t, companyId } = await setup();
		await t.run((ctx) => ctx.db.patch(companyId, { name: "Fjordkode" }));
		await t.mutation(register, { companyName: "Fjordkode", email: "ingrid@fjordkode.no" });

		const [row] = await (await createPlannerClient(t, "Leder", "internal")).query(list, {});
		expect(row).toMatchObject({ companyName: "Fjordkode", companyId: null });
	});

	it("refuses internals who do not plan", async () => {
		const { t } = await setup();
		await expect(
			(await createPlannerClient(t, "Intern", "internal")).query(list, {}),
		).rejects.toThrow("Unauthorized");
	});
});

describe("telling companies when applications open", () => {
	async function loadCompanyInterest(t: TestBackend) {
		return await t.run((ctx) => ctx.db.query("companyInterest").collect());
	}

	it("keeps one row per email address, with the latest name", async () => {
		const { t } = await setup();

		await t.mutation(register, { companyName: "Fjordkode", email: "Ingrid@Fjordkode.no" });
		await t.mutation(register, { companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" });

		expect(await loadCompanyInterest(t)).toMatchObject([
			{ companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" },
		]);
	});

	it("schedules the email when a semester opens, and only then", async () => {
		const { t } = await setup();
		const editor = await insertUser(t, "kari@ifinavet.no");
		await grantRole(t, editor._id, "editor");
		await insertInternal(t, editor._id, "Bedriftskontakt");
		const semesterId = await insertSemester(t, { year: 2099, status: "draft" });
		await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: "2027-01-21" }));
		const setStatus = api.semesterPlanning.semesters.mutations.setStatus;

		await asUser(t, editor).mutation(setStatus, { semesterId, status: "open" });
		await asUser(t, editor).mutation(setStatus, { semesterId, status: "open" });

		const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		expect(
			scheduled.filter(({ name }) => name.includes("notifyApplicationsOpen")).map((s) => s.args),
		).toEqual([[{ semesterId }]]);
	});

	it("lists the companies only while the semester is open", async () => {
		const { t } = await setup();
		await t.mutation(register, { companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" });
		const openId = await insertSemester(t, { status: "open" });
		const draftId = await insertSemester(t, { status: "draft", year: 2028 });
		const interest = internal.semesterPlanning.interest.mutations;

		expect(await t.query(interest.getOpeningNotice, { semesterId: draftId })).toBeNull();
		const opening = await t.query(interest.getOpeningNotice, { semesterId: openId });
		expect(opening).toMatchObject({
			term: "spring",
			year: 2027,
			applicationDeadline: "2026-12-04",
			companies: [{ companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" }],
		});
	});

	it("links every company to the application form on Hugin", async () => {
		const { t } = await setup();
		const semesterId = await insertSemester(t, { status: "open" });
		await t.run((ctx) =>
			ctx.db.insert("companyInterest", {
				companyName: "Fjordkode AS",
				email: "ingrid@fjordkode.no",
			}),
		);
		const send = vi.spyOn(Resend.prototype, "sendEmail").mockResolvedValue("email" as EmailId);

		await t.action(internal.semesterPlanning.interest.emails.notifyApplicationsOpen, {
			semesterId,
		});

		const received = send.mock.calls
			.map(([, email]) => email as unknown as SendEmailOptions)
			.filter(({ to }) => to === "ingrid@fjordkode.no");
		expect(received).toMatchObject([
			{
				subject: "Nå kan dere søke om bedriftsarrangement våren 2027",
				html: expect.stringContaining(`"${HUGIN_URL}/bestill-bedpres"`),
			},
		]);
		expect(await loadCompanyInterest(t)).toEqual([]);
		send.mockRestore();
	});

	it("emails each company once", async () => {
		const { t, companyId } = await setup();
		await t.run((ctx) => ctx.db.patch(companyId, { name: "Fjordkode AS" }));
		await t.mutation(register, { companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" });
		const [row] = await loadCompanyInterest(t);
		const notify = internal.semesterPlanning.interest.mutations.notify;
		const emails = [{ id: row._id, to: row.email, html: "<p>Hei</p>" }];
		const send = vi.spyOn(Resend.prototype, "sendEmail").mockResolvedValue("email" as EmailId);

		await t.mutation(notify, { subject: "Søk nå", emails });
		await t.mutation(notify, { subject: "Søk nå", emails });

		expect(send).toHaveBeenCalledTimes(1);
		expect(send.mock.calls[0]?.[1]).toMatchObject({ to: "ingrid@fjordkode.no", subject: "Søk nå" });
		expect(await listAll(t, "emails")).toMatchObject([
			{ to: ["ingrid@fjordkode.no"], subject: "Søk nå", text: "Hei", audience: "internals" },
		]);
		expect(await listAll(t, "emailRecipients")).toMatchObject([{ companyId }]);
		expect(await loadCompanyInterest(t)).toEqual([]);
		const history = await t.run((ctx) => ctx.db.query("companyInterestHistory").collect());
		expect(history).toMatchObject([{ companyName: "Fjordkode AS" }]);
		expect(history[0]).not.toHaveProperty("email");

		await t.mutation(register, { companyName: "Fjordkode AS", email: "ingrid@fjordkode.no" });
		const [nextRow] = await loadCompanyInterest(t);
		await t.mutation(notify, {
			subject: "Søk nå",
			emails: [{ id: nextRow._id, to: nextRow.email, html: "<p>Hei</p>" }],
		});
		const keys = send.mock.calls.map(
			([, email]) => (email as unknown as SendEmailOptions).idempotencyKey,
		);
		expect(keys).toEqual([`interest:${row._id}`, `interest:${nextRow._id}`]);
		send.mockRestore();
	});
});
