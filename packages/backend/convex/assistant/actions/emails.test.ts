import { HOUR_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import {
	getRefusalMessage,
	insertMember,
	insertUser,
	requireValue,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { stubLocalEnvironment } from "../../../test/localDevelopment";
import {
	CONTACT_ADDRESS,
	captureEmails,
	GROUP_ADDRESS,
	insertContact,
	joinGroup,
	listAll,
	PRIVATE_ADDRESS,
} from "../../../test/mail";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const { chooseSender } = api.mail.drafts;
const ACTION = "emails.send";
const input = {
	to: CONTACT_ADDRESS,
	subject: "Besøk på Ole-Johan Dahls hus",
	text: "Hei!\n\nVi gleder oss.  To mellomrom, <b>ikke</b> kode & 100 %.\n\nHilsen Test",
};

type Member = Awaited<ReturnType<typeof setupMember>>;

const loadEmail = async (member: Member, id: Id<"assistantProposals">) =>
	requireValue((await member.get(id))?.email);

async function setupMail(options?: Parameters<typeof setupMember>[1]) {
	const sent = captureEmails();
	const { t, companyId } = await setup();
	const member = await setupMember(t, options);
	return { t, companyId, member, sent };
}

async function expectNothingSent(t: TestBackend, sent: unknown[]) {
	expect(sent).toEqual([]);
	expect(await listAll(t, "emails")).toEqual([]);
	expect(await listAll(t, "emailRecipients")).toEqual([]);
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

describe("proposal", () => {
	it("sends nothing and logs nothing", async () => {
		const { t, member, sent } = await setupMail();
		const id = await member.createProposal(ACTION, input);
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		await expectNothingSent(t, sent);
		expect(await listAll(t, "emailDrafts")).toHaveLength(1);
		expect(await member.get(id)).toMatchObject({ status: "open", cardVersion: 1 });
	});

	it("leaves no draft behind when it is refused", async () => {
		const { t, member, sent } = await setupMail();
		expect(await member.getProblem(ACTION, { ...input, to: "ugyldig" })).toContain("gyldig");
		expect(await listAll(t, "emailDrafts")).toEqual([]);
		await expectNothingSent(t, sent);
	});

	it.each([
		["blank in the text", { text: "Hei [navn]!" }, "klammer"],
		["blank in the subject", { subject: "Møte [dato]" }, "klammer"],
		["hidden character", { text: "Hei\u200Bdu" }, "skjulte tegn"],
		["reversed text", { subject: "Møte \u202Egnp" }, "skjulte tegn"],
		["header in the subject", { subject: "Møte\nBcc: x@annet.invented" }, "én linje"],
		["header in the address", { to: "a@annet.invented\r\nBcc: b" }, "gyldig"],
		["example address", { to: "kari@example.com" }, "eksempeladresse"],
		["personal link", { text: "Se https://hugin.invented/#token=abc" }, "personlig lenke"],
		["empty text", { text: "   " }, ""],
		[
			"too many recipients",
			{ to: Array.from({ length: 51 }, (_, index) => `a${index}@annet.invented`).join(",") },
			"høyst 50",
		],
	])("refuses a %s", async (_name, change, problem) => {
		const { t, member, sent } = await setupMail();
		expect(requireValue(await member.getProblem(ACTION, { ...input, ...change }))).toContain(
			problem,
		);
		await expectNothingSent(t, sent);
	});

	it("needs a role", async () => {
		const { t } = await setupMail();
		const student = await setupMember(t, { firstName: "Student" });
		await t.run(async (ctx) => {
			for (const right of await ctx.db.query("accessRights").collect())
				await ctx.db.delete(right._id);
		});
		expect(await getRefusalMessage(student.propose(ACTION, input))).toContain("Unauthorized");
	});

	it("explains what is missing without a Navet address", async () => {
		const { t, member } = await setupMail();
		await t.run((ctx) => ctx.db.patch(member._id, { email: "test@uio.invented" }));
		expect(await member.getProblem(ACTION, input)).toContain("ingen adresse på @ifinavet.no");
	});
});

describe("approval", () => {
	it("sends exactly what the card showed", async () => {
		const { t, companyId, member, sent } = await setupMail();
		await insertContact(t, companyId);
		const id = await member.createProposal(ACTION, {
			...input,
			to: `${CONTACT_ADDRESS}, b@annet.invented`,
			cc: "c@annet.invented; b@annet.invented",
			bcc: "d@annet.invented",
			text: input.text.replaceAll("\n", "\r\n"),
		});
		const shown = await loadEmail(member, id);
		expect(shown).toMatchObject({
			from: "Test Testesen <test-intern-internal@ifinavet.no>",
			replyTo: ["test-intern-internal@ifinavet.no"],
			to: [CONTACT_ADDRESS, "b@annet.invented"],
			cc: ["c@annet.invented"],
			bcc: ["d@annet.invented", "test-intern-internal@ifinavet.no"],
			subject: input.subject,
			text: input.text,
		});

		await member.confirm(id, shown.version);
		const { from, replyTo, to, cc, bcc, subject, text, draftId } = shown;
		const message = { from, replyTo, to, cc, bcc, subject, text };
		expect(sent).toEqual([{ ...message, idempotencyKey: `mail:${draftId}` }]);
		expect(await listAll(t, "emails")).toEqual([
			expect.objectContaining({
				...message,
				providerId: "email-1",
				status: "queued",
				audience: "sender",
				sentBy: member._id,
				approval: { userId: member._id, approvedAt: expect.any(Number), version: 1 },
			}),
		]);
		const recipients = await listAll(t, "emailRecipients");
		expect(recipients.map((recipient) => [recipient.address, recipient.companyId])).toEqual([
			[CONTACT_ADDRESS, companyId],
			["b@annet.invented", undefined],
			["c@annet.invented", undefined],
			["d@annet.invented", undefined],
			["test-intern-internal@ifinavet.no", undefined],
		]);
		expect(await member.get(id)).toMatchObject({
			status: "done",
			email: { ...message, delivery: { label: "På vei", hasFailed: false } },
		});
	});

	it("sends once after a double click and a retry", async () => {
		const { t, member, sent } = await setupMail();
		const id = await member.createProposal(ACTION, input);
		await Promise.all([member.confirm(id, 1), member.confirm(id, 1)]);
		await member.confirm(id, 1);
		await member.undo(id);
		await member.confirm(id, 1);
		expect(sent).toHaveLength(1);
		expect(await listAll(t, "emails")).toHaveLength(1);
	});

	it.each([
		["missing", undefined],
		["old", 1],
		["future", 3],
	])("refuses a %s version", async (_name, version) => {
		const { t, member, sent } = await setupMail();
		await joinGroup(t, member._id);
		const id = await member.createProposal(ACTION, input);
		const { draftId } = await loadEmail(member, id);
		await member.caller.mutation(chooseSender, { draftId, address: GROUP_ADDRESS });
		expect(await getRefusalMessage(member.confirm(id, version))).toContain("endret siden");
		await expectNothingSent(t, sent);
		expect(await member.get(id)).toMatchObject({ status: "open", cardVersion: 2 });

		await member.confirm(id, 2);
		expect(sent).toMatchObject([
			{ from: `Web i Navet <${GROUP_ADDRESS}>`, replyTo: [GROUP_ADDRESS], text: input.text },
		]);
	});

	it("belongs to the person who asked", async () => {
		const { t, member, sent } = await setupMail();
		const admin = await setupMember(t, { role: "super-admin" });
		const id = await member.createProposal(ACTION, input);
		const { draftId } = await loadEmail(member, id);
		expect(await admin.get(id)).toBeNull();
		expect(await getRefusalMessage(admin.confirm(id, 1))).toContain("slettet");
		expect(
			await getRefusalMessage(
				admin.caller.mutation(chooseSender, {
					draftId,
					address: "test-intern-super-admin@ifinavet.no",
				}),
			),
		).toContain("Fant ikke");
		await expectNothingSent(t, sent);
	});

	it("needs a role that is still there", async () => {
		const { t, member, sent } = await setupMail();
		const id = await member.createProposal(ACTION, input);
		await t.run(async (ctx) => {
			for (const right of await ctx.db.query("accessRights").collect())
				await ctx.db.delete(right._id);
		});
		expect(await getRefusalMessage(member.confirm(id, 1))).toContain("Unauthorized");
		await expectNothingSent(t, sent);
	});

	it.each(["cancel", "supersede"])("is impossible after a %s", async (end) => {
		const { t, member, sent } = await setupMail();
		const id = await member.createProposal(ACTION, input);
		if (end === "cancel") await member.cancel(id);
		else
			await member.caller.mutation(internal.assistant.proposals.closeProposals, {
				proposalIds: [id],
			});
		await member.confirm(id, 1);
		await expectNothingSent(t, sent);
	});

	it("stops after 50 recipients at once, not counting copies, until an hour has passed", async () => {
		const { t, member, sent } = await setupMail();
		const to = Array.from({ length: 49 }, (_, index) => `a${index}@annet.invented`).join(",");
		const first = await member.createProposal(ACTION, { ...input, to });
		const last = await member.createProposal(ACTION, input);
		const second = await member.createProposal(ACTION, input);
		await member.confirm(first, 1);
		await member.confirm(last, 1);
		expect(await getRefusalMessage(member.confirm(second, 1))).toContain("mye e-post");
		expect(sent).toHaveLength(2);
		expect(await listAll(t, "emails")).toHaveLength(2);
		vi.advanceTimersByTime(HOUR_MS);
		await member.confirm(second, 1);
		expect(sent).toHaveLength(3);
	});

	it("sends nothing in local development", async () => {
		const { t, member, sent } = await setupMail();
		const id = await member.createProposal(ACTION, input);
		stubLocalEnvironment();
		await member.confirm(id, 1);
		expect(sent).toEqual([]);
		expect(await listAll(t, "emails")).toMatchObject([{ status: "sent", text: input.text }]);
	});
});

describe("copy to the sender", () => {
	const OWN_ADDRESS = "test-intern-internal@ifinavet.no";

	it.each([
		["own address", {}, { bcc: [OWN_ADDRESS] }],
		["address of the group", { sender: GROUP_ADDRESS }, { bcc: [OWN_ADDRESS] }],
		["the user as recipient", { to: OWN_ADDRESS }, { to: [OWN_ADDRESS], bcc: [] }],
		["the user on copy", { cc: OWN_ADDRESS }, { cc: [OWN_ADDRESS], bcc: [] }],
		["the user on blind copy", { bcc: OWN_ADDRESS.toUpperCase() }, { bcc: [OWN_ADDRESS] }],
	])("goes to the user once with %s", async (_name, overrides, expected) => {
		const { t, member, sent } = await setupMail();
		await joinGroup(t, member._id);
		const id = await member.createProposal(ACTION, { ...input, ...overrides });
		expect(await loadEmail(member, id)).toMatchObject(expected);
		await member.confirm(id, 1);
		expect(sent).toMatchObject([expected]);
	});

	it("still goes to the user after a change of sender", async () => {
		const { t, member, sent } = await setupMail();
		await joinGroup(t, member._id);
		const id = await member.createProposal(ACTION, input);
		const { draftId } = await loadEmail(member, id);
		await member.caller.mutation(chooseSender, { draftId, address: GROUP_ADDRESS });
		await member.confirm(id, 2);
		expect(sent).toMatchObject([{ replyTo: [GROUP_ADDRESS], bcc: [OWN_ADDRESS] }]);
	});

	it("does not decide who can read the email", async () => {
		const { t, companyId, member } = await setupMail();
		await insertContact(t, companyId, OWN_ADDRESS);
		const send = async (to: string) =>
			member.confirm(await member.createProposal(ACTION, { ...input, to }), 1);
		await send("kollega@ifinavet.no");
		await send(OWN_ADDRESS);
		expect((await listAll(t, "emails")).map(({ audience }) => audience)).toEqual([
			"sender",
			"internals",
		]);
		expect(await listAll(t, "emailRecipients")).toMatchObject([
			{ address: "kollega@ifinavet.no" },
			{ address: OWN_ADDRESS },
			{ address: OWN_ADDRESS, companyId },
		]);
	});

	it("is left out of the limit after the user changes address", async () => {
		const { t, member, sent } = await setupMail();
		await joinGroup(t, member._id);
		const to = Array.from({ length: 49 }, (_, index) => `a${index}@annet.invented`).join(",");
		await member.confirm(await member.createProposal(ACTION, { ...input, to }), 1);
		const last = await member.createProposal(ACTION, { ...input, sender: GROUP_ADDRESS });
		await t.run((ctx) => ctx.db.patch(member._id, { email: "nytt.navn@ifinavet.no" }));
		await member.confirm(last, 1);
		expect(sent).toHaveLength(2);
	});

	it("goes to the group when the user has no Navet address", async () => {
		const { t, member } = await setupMail();
		await joinGroup(t, member._id);
		await t.run((ctx) => ctx.db.patch(member._id, { email: "test@uio.invented" }));
		const id = await member.createProposal(ACTION, input);
		expect(await loadEmail(member, id)).toMatchObject({ bcc: [GROUP_ADDRESS] });
	});
});

describe("sender", () => {
	const listAddresses = async (member: Member) =>
		(await loadEmail(member, await member.createProposal(ACTION, input))).senders.map(
			({ address }) => address,
		);

	it("is the person, their position or their group", async () => {
		const { t, member } = await setupMail({ position: "Leder" });
		expect(await listAddresses(member)).toEqual(["test-leder-internal@ifinavet.no"]);
		await joinGroup(t, member._id);
		await t.run(async (ctx) => {
			for (const position of await ctx.db.query("boardPositions").collect())
				await ctx.db.patch(position._id, { email: "leder@ifinavet.no" });
		});
		expect(await listAddresses(member)).toEqual([
			"test-leder-internal@ifinavet.no",
			"leder@ifinavet.no",
			GROUP_ADDRESS,
		]);
	});

	it("is the active Workspace account", async () => {
		const { t, member } = await setupMail();
		const accountId = await t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				userId: member._id,
				workspaceEmail: "konto@ifinavet.no",
				stage: "active",
				google: "existing",
				updatedAt: 1,
			}),
		);
		expect(await listAddresses(member)).toEqual(["konto@ifinavet.no"]);
		await t.run((ctx) => ctx.db.patch(accountId, { stage: "offboarded" }));
		expect(await member.getProblem(ACTION, input)).toContain("ingen adresse");
	});

	it("can be proposed when it is allowed", async () => {
		const { t, member } = await setupMail();
		const request = { ...input, sender: GROUP_ADDRESS };
		expect(await member.getProblem(ACTION, request)).toContain("Du kan ikke sende fra");
		await joinGroup(t, member._id);
		const id = await member.createProposal(ACTION, request);
		expect(await loadEmail(member, id)).toMatchObject({ replyTo: [GROUP_ADDRESS] });
	});

	it("cannot be an address of someone else", async () => {
		const { member } = await setupMail();
		const { draftId } = await loadEmail(member, await member.createProposal(ACTION, input));
		for (const address of ["leder@ifinavet.no", GROUP_ADDRESS, PRIVATE_ADDRESS])
			expect(
				await getRefusalMessage(member.caller.mutation(chooseSender, { draftId, address })),
			).toContain("Du kan ikke sende fra");
	});

	it("is checked again when the person has left the group", async () => {
		const { t, member, sent } = await setupMail();
		await joinGroup(t, member._id);
		const id = await member.createProposal(ACTION, { ...input, sender: GROUP_ADDRESS });
		await t.run(async (ctx) => {
			for (const row of await ctx.db.query("internals").collect())
				await ctx.db.patch(row._id, { groupId: undefined });
		});
		expect(await getRefusalMessage(member.confirm(id, 1))).toContain("ikke lenger sende fra");
		await expectNothingSent(t, sent);
	});

	it("cannot change after the email is sent", async () => {
		const { t, member } = await setupMail();
		await joinGroup(t, member._id);
		const id = await member.createProposal(ACTION, input);
		const { draftId } = await loadEmail(member, id);
		await member.confirm(id, 1);
		expect(
			await getRefusalMessage(
				member.caller.mutation(chooseSender, { draftId, address: GROUP_ADDRESS }),
			),
		).toContain("allerede sendt");
	});

	it("keeps headers out of the name", async () => {
		const { t, member } = await setupMail();
		await t.run((ctx) =>
			ctx.db.patch(member._id, { firstName: 'Test"\r\nBcc: x@annet.invented,', lastName: "<b>" }),
		);
		const { from } = await loadEmail(member, await member.createProposal(ACTION, input));
		expect(from).toMatch(/^[^\r\n"<>:,@]+ <test-intern-internal@ifinavet\.no>$/);
	});
});

describe("Slack channel", () => {
	it.each([
		["contact of a company", CONTACT_ADDRESS, undefined],
		["private address", PRIVATE_ADDRESS, "kontaktperson for en bedrift"],
		["contact together with a private address", `${CONTACT_ADDRESS},${PRIVATE_ADDRESS}`, "kanal"],
	])("%s", async (_name, to, problem) => {
		const { t, companyId, member } = await setupMail();
		await insertContact(t, companyId);
		const result = await member.caller.mutation(internal.assistant.proposalDrafts.propose, {
			action: ACTION,
			input: { ...input, to },
			isChannel: true,
		});
		if (problem) expect(result).toEqual({ problem: expect.stringContaining(problem) });
		else expect(result).toEqual({ proposalId: expect.any(String) });
	});
});

describe("lookup", () => {
	async function setupSent() {
		const world = await setupMail();
		await insertContact(world.t, world.companyId);
		for (const to of [CONTACT_ADDRESS, PRIVATE_ADDRESS])
			await world.member.confirm(await world.member.createProposal(ACTION, { ...input, to }), 1);
		const search = (reader: Member, args: { company?: string; address?: string } = {}) =>
			reader.caller.query(internal.assistant.emailSearch.search, { isChannel: false, ...args });
		return { ...world, search };
	}
	const listRecipients = (emails: { to: string[] }[]) => emails.map(({ to }) => to[0]);

	it("shows private emails to the sender and admins only", async () => {
		const { t, member, search } = await setupSent();
		const both = [PRIVATE_ADDRESS, CONTACT_ADDRESS];
		expect(listRecipients(await search(member))).toEqual(both);
		const admin = await setupMember(t, { role: "admin" });
		expect(listRecipients(await search(admin))).toEqual(both);
		const colleague = await setupMember(t, { role: "editor" });
		expect(listRecipients(await search(colleague))).toEqual([CONTACT_ADDRESS]);
		expect(await search(colleague, { address: PRIVATE_ADDRESS })).toEqual([]);
	});

	it("shows no private email in a Slack channel, not even to the sender or an admin", async () => {
		const { t, member, search } = await setupSent();
		const admin = await setupMember(t, { role: "super-admin" });
		for (const reader of [member, admin])
			for (const args of [{}, { address: PRIVATE_ADDRESS }]) {
				const emails = await reader.caller.query(internal.assistant.emailSearch.search, {
					...args,
					isChannel: true,
				});
				expect(listRecipients(emails)).toEqual("address" in args ? [] : [CONTACT_ADDRESS]);
			}
		expect(await search(member, { address: PRIVATE_ADDRESS })).toHaveLength(1);
	});

	it("finds the emails to a company", async () => {
		const { member, search } = await setupSent();
		expect(await search(member, { company: "Testbedrift" })).toMatchObject([
			{ companies: ["Testbedrift"], subject: input.subject, text: input.text, status: "På vei" },
		]);
	});

	it("is closed to students", async () => {
		const { t } = await setupSent();
		const student = await insertUser(t, "student@uio.invented");
		await expect(
			t
				.withIdentity({ subject: student.externalId })
				.query(internal.assistant.emailSearch.search, { isChannel: false }),
		).rejects.toThrow(/Unauthorized/);
	});

	it("follows a person with two accounts", async () => {
		const { t, member, search } = await setupSent();
		const second = await insertMember(t, "internal", "test@uio.invented");
		await t.run((ctx) =>
			ctx.db.insert("memberAccounts", {
				userId: member._id,
				workspaceEmail: "test-intern-internal@ifinavet.no",
				uioEmail: "test@uio.invented",
				stage: "active",
				google: "existing",
				updatedAt: 1,
			}),
		);
		const caller = t.withIdentity({ subject: second.externalId });
		expect(await search({ ...member, caller })).toHaveLength(2);
	});
});
