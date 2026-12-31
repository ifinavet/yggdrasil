import type { Doc, Id } from "../_generated/dataModel";
import { findLinkedUserId, internalRoles, isAdmin, requireRole } from "../auth/accessRights";
import type { QueryCtx } from "../functions";

const MAX_LISTED = 10;
const MAX_SCANNED = 200;

export type EmailFilter = Readonly<{
	companyId?: Id<"companies">;
	address?: string;
	hasOpenOnly?: boolean;
}>;

export const findSenderId = async (ctx: QueryCtx, userId: Id<"users">) =>
	(await findLinkedUserId(ctx, userId)) ?? userId;

async function listFilteredEmails(ctx: QueryCtx, { companyId, address }: EmailFilter) {
	const recipients = ctx.db.query("emailRecipients");
	const rows = await (address === undefined
		? recipients.withIndex("by_companyId", (q) => q.eq("companyId", companyId))
		: recipients.withIndex("by_address", (q) => q.eq("address", address))
	)
		.order("desc")
		.take(MAX_SCANNED);
	const recipientRows = rows.filter((row) => !companyId || row.companyId === companyId);
	const emails = await Promise.all(
		[...new Set(recipientRows.map(({ emailId }) => emailId))].map((id) => ctx.db.get(id)),
	);
	return emails.filter((email) => email !== null);
}

async function listNewest(ctx: QueryCtx, senderId: Id<"users">, canReadAll: boolean) {
	if (canReadAll) return await ctx.db.query("emails").order("desc").take(MAX_LISTED);
	const [openEmails, senderEmails] = await Promise.all([
		ctx.db
			.query("emails")
			.withIndex("by_audience", (q) => q.eq("audience", "internals"))
			.order("desc")
			.take(MAX_LISTED),
		ctx.db
			.query("emails")
			.withIndex("by_sentBy", (q) => q.eq("sentBy", senderId))
			.order("desc")
			.take(MAX_LISTED),
	]);
	return [
		...new Map([...openEmails, ...senderEmails].map((email) => [email._id, email])).values(),
	].sort((a, b) => b._creationTime - a._creationTime);
}

async function describeEmail(ctx: QueryCtx, email: Doc<"emails">) {
	const recipients = await ctx.db
		.query("emailRecipients")
		.withIndex("by_emailId", (q) => q.eq("emailId", email._id))
		.collect();
	const companyIds = [...new Set(recipients.flatMap(({ companyId }) => companyId ?? []))];
	const companies = await Promise.all(companyIds.map((id) => ctx.db.get(id)));
	return { ...email, companies: companies.flatMap((company) => company?.name ?? []) };
}

export async function listEmails(ctx: QueryCtx, { hasOpenOnly = false, ...filter }: EmailFilter) {
	const { _id: userId } = await requireRole(ctx, internalRoles);
	const canReadAll = !hasOpenOnly && (await isAdmin(ctx, userId));
	const senderId = await findSenderId(ctx, userId);
	const emails =
		filter.companyId || filter.address
			? await listFilteredEmails(ctx, filter)
			: await listNewest(ctx, senderId, canReadAll);
	const readableEmails = emails.filter(
		({ audience, sentBy }) =>
			audience === "internals" || canReadAll || (!hasOpenOnly && sentBy === senderId),
	);
	return await Promise.all(
		readableEmails.slice(0, MAX_LISTED).map((email) => describeEmail(ctx, email)),
	);
}
