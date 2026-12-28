import type { Doc, Id } from "../../_generated/dataModel";
import { leadOrganizer } from "../../events/helper";
import type { QueryCtx } from "../../functions";
import { FEEDBACK_REPLY_TO } from "./queue";

export async function feedbackSignature(ctx: QueryCtx, eventId: Id<"events">) {
	const user = await leadOrganizer(ctx, eventId);
	if (user) return { name: `${user.firstName} ${user.lastName}`, email: user.email };
	return { name: "Navet", email: FEEDBACK_REPLY_TO };
}

export async function feedbackEmailContext(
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
		signature: await feedbackSignature(ctx, event._id),
	};
}

export type FeedbackEmailContext = NonNullable<Awaited<ReturnType<typeof feedbackEmailContext>>>;
