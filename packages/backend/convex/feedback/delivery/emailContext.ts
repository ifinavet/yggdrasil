import type { Doc, Id } from "../../_generated/dataModel";
import { findLeadOrganizer } from "../../events/helper";
import type { QueryCtx } from "../../functions";
import { findContactEmail } from "../../iam/accounts";
import { formatFullName } from "../../users/names";
import { FEEDBACK_REPLY_TO } from "./queue";

export async function loadFeedbackSignature(ctx: QueryCtx, eventId: Id<"events">) {
	const user = await findLeadOrganizer(ctx, eventId);
	if (user)
		return {
			name: formatFullName(user),
			email: await findContactEmail(ctx, user._id, user.email),
		};
	return { name: "Navet", email: FEEDBACK_REPLY_TO };
}

export async function loadFeedbackEmailContext(
	ctx: QueryCtx,
	event: Doc<"events">,
	recipient: Doc<"users">,
) {
	const company = await ctx.db.get(event.hostingCompany);
	if (!company) return null;
	return {
		title: event.title,
		firstName: recipient.firstName.trim(),
		companyName: company.name,
		signature: await loadFeedbackSignature(ctx, event._id),
	};
}

export type FeedbackEmailContext = NonNullable<
	Awaited<ReturnType<typeof loadFeedbackEmailContext>>
>;
