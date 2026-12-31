import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { insertUser, runLive, setup, type TestBackend, type TestUser } from "../../test/fixtures";
import {
	buildLoggedEmail,
	CONTACT_ADDRESS,
	insertContact,
	listAll,
	PRIVATE_ADDRESS,
} from "../../test/mail";
import { internal } from "../_generated/api";
import { logEmail } from "./log";

const ADDRESS = "test@ifinavet.no";
const { deleteFromClerk } = internal.users.clerk.mutations;

const insertEmail = (t: TestBackend, overrides?: Parameters<typeof buildLoggedEmail>[0]) =>
	runLive(t, (ctx) => logEmail(ctx, buildLoggedEmail(overrides)));

async function eraseUser(t: TestBackend, { externalId }: TestUser) {
	await t.mutation(deleteFromClerk, { clerkUserId: externalId });
	await t.finishAllScheduledFunctions(vi.runAllTimers);
}

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupErasure() {
	const { t, companyId } = await setup();
	await insertContact(t, companyId);
	const user = await insertUser(t, ADDRESS);
	return { t, companyId, user };
}

it("deletes private emails and removes the name from emails to companies", async () => {
	const { t, companyId, user } = await setupErasure();
	const text = `Hei!\nHilsen Test Testesen, ${ADDRESS}`;
	await insertEmail(t, { sentBy: user._id, text });
	await insertEmail(t, { sentBy: user._id, text, to: [PRIVATE_ADDRESS] });
	await eraseUser(t, user);
	const emails = await listAll(t, "emails");
	expect(emails).toMatchObject([
		{
			from: "[fjernet] <[fjernet]>",
			replyTo: ["[fjernet]"],
			to: [CONTACT_ADDRESS],
			text: "Hei!\nHilsen [fjernet], [fjernet]",
		},
	]);
	expect(emails[0]?.sentBy).toBeUndefined();
	expect(await listAll(t, "emailRecipients")).toMatchObject([
		{ address: CONTACT_ADDRESS, companyId },
	]);
});

it("removes the address from emails the person received", async () => {
	const { t, user } = await setupErasure();
	const colleague = await insertUser(t, "ola@ifinavet.no", { firstName: "Ola" });
	await insertEmail(t, {
		from: "Ola Testesen <ola@ifinavet.no>",
		replyTo: ["ola@ifinavet.no"],
		sentBy: colleague._id,
		to: [CONTACT_ADDRESS],
		cc: [ADDRESS],
	});
	await eraseUser(t, user);
	expect(await listAll(t, "emails")).toMatchObject([
		{ sentBy: colleague._id, to: [CONTACT_ADDRESS], cc: ["[fjernet]"] },
	]);
	const recipients = await listAll(t, "emailRecipients");
	expect(recipients.map(({ address }) => address)).toEqual([CONTACT_ADDRESS, "[fjernet]"]);
});

it("continues after the first batch", async () => {
	const { t, user } = await setupErasure();
	for (let index = 0; index < 60; index++)
		await insertEmail(t, { sentBy: user._id, to: [PRIVATE_ADDRESS] });
	await eraseUser(t, user);
	expect(await listAll(t, "emails")).toEqual([]);
	expect(await listAll(t, "emailRecipients")).toEqual([]);
});
