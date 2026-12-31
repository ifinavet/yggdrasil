import type { EmailEvent, EmailId } from "@convex-dev/resend";
import { MINUTE_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { grantRole, insertUser, runLive, setup, type TestBackend } from "../../test/fixtures";
import {
	buildEmailCallback,
	buildLoggedEmail,
	CONTACT_ADDRESS,
	insertContact,
	listAll,
	PRIVATE_ADDRESS,
} from "../../test/mail";
import { api, internal } from "../_generated/api";
import { trackedEmail } from "../lib/trackedEmail";
import { logEmail } from "./log";

const { onEmailEvent } = internal.feedback.delivery.messages;

const insertEmail = (t: TestBackend, overrides?: Parameters<typeof buildLoggedEmail>[0]) =>
	runLive(t, (ctx) => logEmail(ctx, buildLoggedEmail(overrides)));

const getStatus = async (t: TestBackend) => (await listAll(t, "emails"))[0]?.status;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe("delivery status", () => {
	it.each<[string, EmailEvent["type"][], string]>([
		["delivered", ["email.sent", "email.delivered"], "delivered"],
		["late sent event", ["email.delivered", "email.sent"], "delivered"],
		["bounce", ["email.sent", "email.bounced"], "bounced"],
		["complaint", ["email.delivered", "email.complained"], "complained"],
		["delay", ["email.sent", "email.delivery_delayed"], "delayed"],
	])("%s", async (_name, types, status) => {
		const { t } = await setup();
		await insertEmail(t);
		for (const type of types)
			await t.mutation(onEmailEvent, await buildEmailCallback(type, "provider"));
		expect(await getStatus(t)).toBe(status);
	});

	it("leaves other emails alone", async () => {
		const { t } = await setup();
		await insertEmail(t);
		await t.mutation(onEmailEvent, await buildEmailCallback("email.bounced", "another"));
		expect(await getStatus(t)).toBe("queued");
	});
});

describe("recover", () => {
	const recoverStatus = async (age: number, status: string | null) => {
		const { t } = await setup();
		vi.spyOn(trackedEmail, "status").mockResolvedValue(
			(status && { status }) as Awaited<ReturnType<typeof trackedEmail.status>>,
		);
		await insertEmail(t);
		vi.advanceTimersByTime(age);
		await t.mutation(internal.mail.log.recover, {});
		return await getStatus(t);
	};

	it.each([
		["failed", "failed"],
		["cancelled", "failed"],
		["sent", "sent"],
		["waiting", "queued"],
		[null, "failed"],
	])("turns %s at the provider into %s", async (provider, status) => {
		expect(await recoverStatus(11 * MINUTE_MS, provider)).toBe(status);
	});

	it("waits ten minutes", async () => {
		expect(await recoverStatus(9 * MINUTE_MS, "failed")).toBe("queued");
	});
});

describe("audience", () => {
	it.each([
		["contact", { to: [CONTACT_ADDRESS] }, "internals"],
		["contact and colleague", { to: [CONTACT_ADDRESS], cc: ["web@ifinavet.no"] }, "internals"],
		["contact and stranger", { to: [CONTACT_ADDRESS], bcc: [PRIVATE_ADDRESS] }, "sender"],
		["colleague", { to: ["web@ifinavet.no"] }, "sender"],
		["stranger", { to: [PRIVATE_ADDRESS] }, "sender"],
	])("%s", async (_name, recipients, audience) => {
		const { t, companyId } = await setup();
		await insertContact(t, companyId);
		await insertEmail(t, recipients);
		expect(await listAll(t, "emails")).toMatchObject([{ audience }]);
	});

	it("links the contact in every company that has the address", async () => {
		const { t, companyId } = await setup();
		const other = await t.run(async (ctx) => {
			const { _id, _creationTime, ...company } = (await ctx.db.get(companyId)) ?? expect.fail();
			return ctx.db.insert("companies", {
				...company,
				name: "Annen bedrift",
				orgNumber: 987654321,
			});
		});
		const contactIds = [await insertContact(t, companyId), await insertContact(t, other)];
		await insertEmail(t);
		const recipients = await listAll(t, "emailRecipients");
		expect(recipients.map(({ contactId }) => contactId)).toEqual(contactIds);
	});
});

describe("deleted company", () => {
	it("keeps the emails and hides the name", async () => {
		const { t, companyId } = await setup();
		await insertContact(t, companyId);
		await insertEmail(t);
		const admin = await insertUser(t, "admin@ifinavet.no");
		await grantRole(t, admin._id, "admin");
		const caller = t.withIdentity({ subject: admin.externalId });
		await caller.mutation(api.companies.mutations.remove, { id: companyId });
		const emails = await caller.query(internal.assistant.emailSearch.search, { isChannel: false });
		expect(emails).toMatchObject([{ to: [CONTACT_ADDRESS], companies: [] }]);
	});
});

it("queues the email unchanged in the real Resend component", async () => {
	const { t } = await setup();
	vi.stubEnv("APP_ENV", "test");
	trackedEmail.config.apiKey = "re_test";
	const { providerId, status, ...message } = buildLoggedEmail({
		cc: [PRIVATE_ADDRESS],
		bcc: ["skjult@annet.invented"],
		text: "Hei  du\n\n<b>&amp;</b> æøå",
	});
	const id = await t.run((ctx) => trackedEmail.sendEmail(ctx, message));
	const stored = await t.run((ctx) => trackedEmail.get(ctx, id as EmailId));
	expect(stored).toMatchObject(message);
	expect(stored?.html).toBeUndefined();
	vi.unstubAllEnvs();
});
