import type { ObjectType } from "convex/values";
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

export async function classifyRecipients(ctx: QueryCtx, { to, cc, bcc }: Recipients) {
	const addresses = [...to, ...cc, ...bcc];
	const contacts = await Promise.all(addresses.map((address) => findContacts(ctx, address)));
	const isOpen =
		contacts.some((matches) => matches.length > 0) &&
		addresses.every(
			(address, index) => (contacts[index] ?? []).length > 0 || isNavetAddress(address),
		);
	return {
		recipients: addresses.flatMap((address, index) =>
			contacts[index]?.length ? contacts[index] : [{ address }],
		),
		audience: isOpen ? ("internals" as const) : ("sender" as const),
	};
}
