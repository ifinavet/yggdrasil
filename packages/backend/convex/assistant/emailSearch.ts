import { normalizeEmail } from "@workspace/shared/iam";
import { v } from "convex/values";
import { internalRoles, requireRole } from "../auth/accessRights";
import { internalQuery } from "../functions";
import { EMAIL_DELIVERY_LABELS } from "../lib/emailDelivery";
import { listEmails } from "../mail/queries";
import { findCompany } from "./actions/targets";

export const search = internalQuery({
	args: {
		company: v.optional(v.string()),
		address: v.optional(v.string()),
		isChannel: v.boolean(),
	},
	handler: async (ctx, { company, address, isChannel }) => {
		await requireRole(ctx, internalRoles);
		const emails = await listEmails(ctx, {
			companyId: company ? (await findCompany(ctx, company))._id : undefined,
			address: address && normalizeEmail(address),
			hasOpenOnly: isChannel,
		});
		return emails.map(({ _creationTime, status, companies, from, to, cc, bcc, subject, text }) => ({
			sentAt: _creationTime,
			status: EMAIL_DELIVERY_LABELS[status],
			companies,
			from,
			to,
			cc,
			bcc,
			subject,
			text,
		}));
	},
});
