import type { EmailEvent, EmailId, SendEmailOptions } from "@convex-dev/resend";
import type { WithoutSystemFields } from "convex/server";
import { vi } from "vitest";
import type { Doc, Id } from "../convex/_generated/dataModel";
import { trackedEmail } from "../convex/lib/trackedEmail";
import { insertInternalGroup } from "./admissions-fixtures";
import type { TestBackend } from "./fixtures";

export const CONTACT_ADDRESS = "kontakt@testbedrift.invented";
export const PRIVATE_ADDRESS = "ukjent@annet.invented";
export const GROUP_ADDRESS = "web@ifinavet.no";

export function captureEmails() {
	const sent: SendEmailOptions[] = [];
	vi.spyOn(trackedEmail, "sendEmail").mockImplementation((async (
		_ctx: unknown,
		options: SendEmailOptions,
	) => {
		sent.push(options);
		return `email-${sent.length}` as EmailId;
	}) as typeof trackedEmail.sendEmail);
	return sent;
}

export const insertContact = (
	t: TestBackend,
	companyId: Id<"companies">,
	email = CONTACT_ADDRESS,
) =>
	t.run((ctx) =>
		ctx.db.insert("companyContacts", { companyId, name: "Kontakt", email, phone: "" }),
	);

export async function joinGroup(
	t: TestBackend,
	userId: Id<"users">,
	{ name = "Web", email = GROUP_ADDRESS } = {},
) {
	const groupId = await insertInternalGroup(t, name);
	await t.run(async (ctx) => {
		await ctx.db.patch(groupId, { email });
		const members = await ctx.db.query("internals").collect();
		for (const member of members)
			if (member.userId === userId) await ctx.db.patch(member._id, { groupId });
	});
	return groupId;
}

export const listAll = <Table extends "emails" | "emailDrafts" | "emailRecipients">(
	t: TestBackend,
	table: Table,
) => t.run((ctx) => ctx.db.query(table).collect()) as Promise<Doc<Table>[]>;

export const buildLoggedEmail = (
	overrides: Partial<Omit<WithoutSystemFields<Doc<"emails">>, "audience">> = {},
) => ({
	from: "Test Testesen <test@ifinavet.no>",
	replyTo: ["test@ifinavet.no"],
	to: [CONTACT_ADDRESS],
	cc: [],
	bcc: [],
	subject: "Emne",
	text: "Tekst",
	providerId: "provider",
	status: "queued" as const,
	...overrides,
});

export async function buildEmailCallback(
	type: EmailEvent["type"],
	id: string,
): Promise<{ id: EmailId; event: EmailEvent }> {
	const data = {
		email_id: id,
		created_at: new Date().toISOString(),
		from: "info@ifinavet.no",
		to: ["feedback@example.test"],
		subject: "Feedback",
	};
	if (type === "email.bounced")
		Object.assign(data, {
			bounce: { message: "Undeliverable", subType: "General", type: "Permanent" },
		});
	return {
		id: id as EmailId,
		event: { type, created_at: new Date().toISOString(), data } as EmailEvent,
	};
}
