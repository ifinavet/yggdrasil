import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../functions";
import { REMOVED } from "../lib/redaction";
import { formatFullName } from "../users/names";

const ERASE_BATCH = 50;

const personFields = {
	userId: v.id("users"),
	name: v.string(),
	addresses: v.array(v.string()),
};
type Person = { userId: Id<"users">; name: string; addresses: string[] };

const listRecipients = (ctx: MutationCtx, emailId: Id<"emails">) =>
	ctx.db
		.query("emailRecipients")
		.withIndex("by_emailId", (q) => q.eq("emailId", emailId))
		.collect();

function redactPerson(email: Doc<"emails">, { name, addresses }: Person) {
	const secrets = [name, ...addresses].filter(Boolean);
	const clean = (text: string) =>
		secrets.reduce((cleaned, secret) => cleaned.replaceAll(secret, REMOVED), text);
	return {
		from: clean(email.from),
		replyTo: email.replyTo.map(clean),
		to: email.to.map(clean),
		cc: email.cc.map(clean),
		bcc: email.bcc.map(clean),
		subject: clean(email.subject),
		text: clean(email.text),
	};
}

export async function removeEmail(ctx: MutationCtx, emailId: Id<"emails">) {
	for (const { _id } of await listRecipients(ctx, emailId)) await ctx.db.delete(_id);
	if (await ctx.db.get(emailId)) await ctx.db.delete(emailId);
}

async function eraseSentEmails(ctx: MutationCtx, person: Person) {
	const emails = await ctx.db
		.query("emails")
		.withIndex("by_sentBy", (q) => q.eq("sentBy", person.userId))
		.take(ERASE_BATCH);
	for (const email of emails)
		if (email.audience === "internals")
			await ctx.db.patch(email._id, { ...redactPerson(email, person), sentBy: undefined });
		else await removeEmail(ctx, email._id);
	return emails.length === ERASE_BATCH;
}

async function eraseAddress(ctx: MutationCtx, person: Person, address: string) {
	const recipients = await ctx.db
		.query("emailRecipients")
		.withIndex("by_address", (q) => q.eq("address", address))
		.take(ERASE_BATCH);
	for (const { _id, emailId } of recipients) {
		const email = await ctx.db.get(emailId);
		if (email) await ctx.db.patch(emailId, redactPerson(email, person));
		await ctx.db.patch(_id, { address: REMOVED });
	}
	return recipients.length === ERASE_BATCH;
}

async function erasePerson(ctx: MutationCtx, person: Person) {
	const fullBatchFlags = [await eraseSentEmails(ctx, person)];
	for (const address of person.addresses)
		fullBatchFlags.push(await eraseAddress(ctx, person, address));
	if (fullBatchFlags.includes(true))
		await ctx.scheduler.runAfter(0, internal.mail.erasure.eraseBatch, person);
}

export const eraseBatch = internalMutation({
	args: personFields,
	returns: v.null(),
	handler: async (ctx, person) => {
		await erasePerson(ctx, person);
		return null;
	},
});

export const eraseUserEmails = (ctx: MutationCtx, user: Doc<"users">, addresses: string[]) =>
	erasePerson(ctx, {
		userId: user._id,
		name: formatFullName(user),
		addresses: [...new Set(addresses.filter(Boolean))],
	});
