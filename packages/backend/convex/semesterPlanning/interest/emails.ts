"use node";

import { render } from "@react-email/render";
import ApplicationsOpenEmail from "@workspace/emails/applications-open-email";
import CompanyInterestEmail from "@workspace/emails/company-interest-email";
import { COMPANY_CONTACT_EMAIL } from "@workspace/shared/constants/contact";
import { formatSemesterName } from "@workspace/shared/semester/labels";
import { formatDay } from "@workspace/shared/time";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { isLocalDevelopment } from "../../auth/local";
import { internalAction } from "../../functions";
import { NAVET_SENDER } from "../../lib/emailAddress";
import { getHuginOrigin } from "../../lib/origins";
import { transactionalEmail } from "../../lib/transactionalEmail";

export const sendInterestEmail = internalAction({
	args: { companyName: v.string(), email: v.string() },
	returns: v.null(),
	handler: async (ctx, { companyName, email }) => {
		if (isLocalDevelopment()) {
			console.log(`${companyName} (${email}) vil vite når søknadene åpner.`);
			return null;
		}

		const html = await render(CompanyInterestEmail({ companyName, email }));
		await transactionalEmail.sendEmail(ctx, {
			from: NAVET_SENDER,
			replyTo: [email],
			to: COMPANY_CONTACT_EMAIL,
			subject: `${companyName} vil vite når søknadene åpner`,
			html,
		});
		return null;
	},
});

const BATCH = 50;

export const notifyApplicationsOpen = internalAction({
	args: { semesterId: v.id("semesters") },
	returns: v.null(),
	handler: async (ctx, { semesterId }) => {
		const opening = await ctx.runQuery(
			internal.semesterPlanning.interest.mutations.getOpeningNotice,
			{
				semesterId,
			},
		);
		if (!opening || opening.companies.length === 0) return;

		const semester = formatSemesterName(opening.term, opening.year, { inSentence: true });
		const deadline = formatDay(opening.applicationDeadline, "long");
		const url = new URL("/bestill-bedpres", getHuginOrigin()).toString();
		const emails = [];
		for (const { _id, companyName, email } of opening.companies) {
			const html = await render(ApplicationsOpenEmail({ companyName, semester, deadline, url }));
			emails.push({ id: _id, to: email, html });
		}
		const subject = `Nå kan dere søke om bedriftsarrangement ${semester}`;
		for (let start = 0; start < emails.length; start += BATCH) {
			await ctx.runMutation(internal.semesterPlanning.interest.mutations.notify, {
				subject,
				emails: emails.slice(start, start + BATCH),
			});
		}
	},
});
