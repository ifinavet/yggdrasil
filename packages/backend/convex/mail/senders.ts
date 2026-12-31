import { NAVET_EMAIL_DOMAIN } from "@workspace/shared/constants/contact";
import { getEmailDomain, normalizeEmail } from "@workspace/shared/iam";
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../functions";
import { findUserAccount } from "../iam/accounts";
import { formatEmailAddress } from "../lib/emailAddress";
import { formatFullName } from "../users/names";
import { listUserGroups } from "../users/organization/groups";
import { findCallerInternal } from "../users/organization/helper";

export type Sender = Readonly<{ from: string; address: string }>;

export const isNavetAddress = (address: string) => getEmailDomain(address) === NAVET_EMAIL_DOMAIN;

async function findUserAddress(ctx: QueryCtx, user: Doc<"users">) {
	const account = await findUserAccount(ctx, user._id, user.email);
	if (!account) return user.email;
	return account.stage === "active" ? account.workspaceEmail : undefined;
}

export async function listSenders(ctx: QueryCtx, user: Doc<"users">): Promise<Sender[]> {
	const member = await findCallerInternal(ctx, user._id);
	const [userAddress, position, groups] = await Promise.all([
		findUserAddress(ctx, user),
		member?.positionId ? ctx.db.get(member.positionId) : null,
		listUserGroups(ctx, user._id, member),
	]);
	const senders = new Map<string, Sender>();
	const addressOwners = [
		{ name: formatFullName(user), email: userAddress },
		...[position, ...groups].flatMap((owner) =>
			owner ? [{ name: `${owner.name} i Navet`, email: owner.email }] : [],
		),
	];
	for (const { name, email } of addressOwners) {
		const address = normalizeEmail(email ?? "");
		if (isNavetAddress(address) && !senders.has(address))
			senders.set(address, { from: formatEmailAddress(name, address), address });
	}
	return [...senders.values()];
}

export async function requireSender(ctx: QueryCtx, user: Doc<"users">, address?: string) {
	const senders = await listSenders(ctx, user);
	const [defaultSender] = senders;
	if (!defaultSender)
		throw new ConvexError(
			`Du har ingen adresse på @${NAVET_EMAIL_DOMAIN} å sende fra. Be en administrator om hjelp.`,
		);
	if (address === undefined) return defaultSender;
	const sender = senders.find((candidate) => candidate.address === normalizeEmail(address));
	if (!sender)
		throw new ConvexError(
			`Du kan ikke sende fra ${address}. Du kan sende fra ${senders.map((candidate) => candidate.address).join(", ")}.`,
		);
	return sender;
}
