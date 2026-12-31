import { normalizeEmail } from "@workspace/shared/iam";
import type { ObjectType } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";
import type { messageFields } from "./schema";
import { isNavetAddress } from "./senders";

const MAX_CONTACTS_PER_ADDRESS = 10;

export type Message = ObjectType<typeof messageFields>;
type Recipients = Pick<Message, "to" | "cc" | "bcc">;

async function findContacts(ctx: QueryCtx, address: string) {
	const contacts = await ctx.db
		.query("companyContacts")
		.withIndex("by_email", (q) => q.eq("email", address))
		.take(MAX_CONTACTS_PER_ADDRESS);
	return contacts.map(({ _id, companyId }) => ({ address, companyId, contactId: _id }));
}

function linkCompany(
	contacts: Awaited<ReturnType<typeof findContacts>>,
	address: string,
	companyId: Id<"companies">,
) {
	const companyContacts = contacts.filter((contact) => contact.companyId === companyId);
	return companyContacts.length > 0 ? companyContacts : [{ address, companyId }];
}

export async function classifyRecipients(
	ctx: QueryCtx,
	{ to, cc, bcc }: Recipients,
	companyId?: Id<"companies">,
) {
	const addresses = [...to, ...cc, ...bcc].map(normalizeEmail);
	const contacts = await Promise.all(
		addresses.map(async (address) => {
			const matches = await findContacts(ctx, address);
			return companyId && to.map(normalizeEmail).includes(address)
				? linkCompany(matches, address, companyId)
				: matches;
		}),
	);
	const isOpen =
		companyId !== undefined ||
		(contacts.some((matches) => matches.length > 0) &&
			addresses.every(
				(address, index) => (contacts[index] ?? []).length > 0 || isNavetAddress(address),
			));
	return {
		recipients: addresses.flatMap((address, index) =>
			contacts[index]?.length ? contacts[index] : [{ address }],
		),
		audience: isOpen ? ("internals" as const) : ("sender" as const),
	};
}
