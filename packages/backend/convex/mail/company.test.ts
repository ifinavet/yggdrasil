import type { EmailId } from "@convex-dev/resend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { insertUser, runLive, setup, type TestBackend } from "../../test/fixtures";
import {
	buildEmailCallback,
	CONTACT_ADDRESS,
	captureEmails,
	insertContact,
	listAll,
	PRIVATE_ADDRESS,
} from "../../test/mail";
import { internal } from "../_generated/api";
import { trackedEmail } from "../lib/trackedEmail";
import { sendCompanyEmail } from "./company";

const { send } = internal.mail.company;
const content = {
	from: "Navet <info@ifinavet.no>",
	replyTo: ["info@ifinavet.no"],
	subject: "Kvittering",
	html: "<p>Hei</p><p>Takk for bestillingen.</p>",
	idempotencyKey: "receipt",
};

const sendLive = (t: TestBackend, email: Partial<Parameters<typeof sendCompanyEmail>[1]>) =>
	runLive(t, (ctx) => sendCompanyEmail(ctx, { ...content, to: CONTACT_ADDRESS, ...email }));

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

it("sends the email unchanged and logs its text", async () => {
	const { t, companyId } = await setup();
	const sent = captureEmails();
	const email = { ...content, to: CONTACT_ADDRESS };
	await t.mutation(send, { ...email, companyId });
	expect(sent).toEqual([email]);
	expect(await listAll(t, "emails")).toMatchObject([
		{
			from: content.from,
			replyTo: content.replyTo,
			to: [CONTACT_ADDRESS],
			cc: [],
			bcc: [],
			subject: "Kvittering",
			text: "Hei\n\nTakk for bestillingen.",
			providerId: "email-1",
			status: "queued",
			audience: "internals",
		},
	]);
});

it("updates the status from the provider", async () => {
	const { t, companyId } = await setup();
	captureEmails();
	await t.mutation(send, { ...content, companyId, to: CONTACT_ADDRESS });
	await t.mutation(
		internal.feedback.delivery.messages.onEmailEvent,
		buildEmailCallback("email.bounced", "email-1"),
	);
	expect(await listAll(t, "emails")).toMatchObject([{ status: "bounced" }]);
});

it("logs without sending in local development", async () => {
	const { t } = await setup();
	const sent = captureEmails();
	vi.stubEnv("APP_ENV", "local");
	vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");
	await sendLive(t, {});
	await sendLive(t, {});
	expect(sent).toEqual([]);
	expect(await listAll(t, "emails")).toMatchObject([
		{ status: "sent", providerId: "local:receipt" },
	]);
});

describe("real Resend component", () => {
	const { apiKey } = trackedEmail.config;
	beforeEach(() => {
		vi.stubEnv("APP_ENV", "test");
		trackedEmail.config.apiKey = "re_test";
	});
	afterEach(() => {
		trackedEmail.config.apiKey = apiKey;
	});

	const loadProviderEmails = async (t: TestBackend) => {
		const emails = await listAll(t, "emails");
		return await t.run((ctx) =>
			Promise.all(emails.map(({ providerId }) => trackedEmail.get(ctx, providerId as EmailId))),
		);
	};

	it("keeps the first email when a key is repeated", async () => {
		const { t } = await setup();
		const first = await sendLive(t, {});
		const repeated = await sendLive(t, { subject: "Endret" });
		expect(repeated).toEqual(first);
		expect(await listAll(t, "emails")).toMatchObject([{ subject: "Kvittering" }]);
		expect(await listAll(t, "emailRecipients")).toHaveLength(1);
		expect(await loadProviderEmails(t)).toMatchObject([{ subject: "Kvittering" }]);
	});

	it("sends again with a new key", async () => {
		const { t } = await setup();
		const { providerId } = await sendLive(t, {});
		expect((await sendLive(t, { idempotencyKey: "second" })).providerId).not.toBe(providerId);
		expect(await loadProviderEmails(t)).toHaveLength(2);
	});

	it("queues nothing when the mutation rolls back", async () => {
		const { t } = await setup();
		let providerId = "";
		await expect(
			runLive(t, async (ctx) => {
				({ providerId } = await sendCompanyEmail(ctx, { ...content, to: CONTACT_ADDRESS }));
				throw new Error("Rolled back");
			}),
		).rejects.toThrow("Rolled back");
		expect(await t.run((ctx) => trackedEmail.get(ctx, providerId as EmailId))).toBeNull();
		expect(await listAll(t, "emails")).toEqual([]);
	});
});

it.each([
	["html button", { html: '<a href="https://test.invented/a#token=secret">Åpne</a> Hilsen' }],
	["bare link", { text: "Åpne https://test.invented/a#token=secret Hilsen" }],
	["query", { text: "Åpne https://test.invented/a?b=1&token=secret\nHilsen" }],
	["brackets", { text: "Åpne [https://test.invented/a#token=secret] Hilsen" }],
])("hides the personal link: %s", async (_name, body) => {
	const { t } = await setup();
	const sent = captureEmails();
	await sendLive(t, body);
	const [email] = await listAll(t, "emails");
	expect(email?.text).toMatch(/^Åpne \(personlig lenke\)\s+Hilsen$/);
	expect(JSON.stringify(sent)).toContain("token=secret");
});

it("keeps ordinary links", async () => {
	const { t } = await setup();
	captureEmails();
	await sendLive(t, { text: "Se https://ifinavet.no/annonser" });
	expect(await listAll(t, "emails")).toMatchObject([{ text: "Se https://ifinavet.no/annonser" }]);
});

it.each([
	["known company", true, "internals"],
	["unknown company", false, "sender"],
])("audience: %s", async (_name, isKnown, audience) => {
	const { t, companyId } = await setup();
	captureEmails();
	await insertUser(t, "ansvarlig@ifinavet.no");
	await sendLive(t, {
		companyId: isKnown ? companyId : undefined,
		to: PRIVATE_ADDRESS.toUpperCase(),
		bcc: ["ansvarlig@ifinavet.no"],
	});
	expect(await listAll(t, "emails")).toMatchObject([{ audience }]);
	const recipients = await listAll(t, "emailRecipients");
	expect(recipients.map(({ address, companyId }) => [address, companyId])).toEqual([
		[PRIVATE_ADDRESS, isKnown ? companyId : undefined],
		["ansvarlig@ifinavet.no", undefined],
	]);
});

it("links the contact person of the company", async () => {
	const { t, companyId } = await setup();
	captureEmails();
	const contactId = await insertContact(t, companyId);
	await sendLive(t, { companyId });
	expect(await listAll(t, "emailRecipients")).toMatchObject([
		{ address: CONTACT_ADDRESS, companyId, contactId },
	]);
});
