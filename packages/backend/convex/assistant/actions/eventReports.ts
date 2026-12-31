import { reportRecipientSchema } from "@workspace/shared/feedback/report";
import { pluralize } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import { findLatestCampaign } from "../../feedback/delivery/campaigns";
import { findCampaignReport } from "../../feedback/reports/helpers";
import type { QueryCtx } from "../../functions";
import { type Action, allowInternals, defineAction, listValues } from "./define";
import { eventTarget, findRecentEvent } from "./targets";

const { mutations } = api.feedback.reports;

async function requireReport(ctx: QueryCtx, target: { event: string; eventDate?: string }) {
	const event = await findRecentEvent(ctx, target);
	const campaign = await findLatestCampaign(ctx, event._id);
	const report = campaign && (await findCampaignReport(ctx, campaign._id));
	if (!report || report.status === "building")
		throw new ConvexError("Arrangementet har ingen ferdig rapport ennå.");
	return { event, report, version: { reportId: report._id, revision: report.revision } };
}

const getReportPath = ({ _id }: Doc<"events">) => `/events/${_id}/report`;

export const sendReport: Action = defineAction({
	description:
		"Godkjenn rapporten med tilbakemeldingene fra studentene og send den på e-post til bedriften. Uten recipientEmail brukes adressen som står på rapporten. Vil brukeren skjule svar fra bedriften, må det gjøres på rapporten i Bifrost først.",
	input: z.object({
		...eventTarget,
		recipientEmail: reportRecipientSchema.shape.recipientEmail.optional(),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { recipientEmail: newRecipient, ...target }) => {
		const { event, report, version } = await requireReport(ctx, target);
		const recipientEmail = newRecipient ?? report.recipientEmail;
		if (!recipientEmail)
			throw new ConvexError("Spør brukeren hvilken adresse hos bedriften rapporten skal til.");
		return {
			title: "Send rapporten til bedriften på e-post",
			changes: listValues({
				Arrangement: event.title,
				"E-post til": recipientEmail,
				Svar: pluralize(report.totalResponses, "student", "studenter"),
			}),
			path: getReportPath(event),
			save: () => ctx.runMutation(mutations.approve, { ...version, recipientEmail }),
		};
	},
});

export const resendReport: Action = defineAction({
	description: "Send rapporten til bedriften på nytt når e-posten ikke kom frem.",
	input: z.object(eventTarget),
	isAllowed: allowInternals,
	plan: async (ctx, target) => {
		const { event, report, version } = await requireReport(ctx, target);
		return {
			title: "Send rapporten til bedriften på nytt",
			changes: listValues({ Arrangement: event.title, "E-post til": report.recipientEmail }),
			path: getReportPath(event),
			save: () => ctx.runMutation(mutations.retryDelivery, version),
		};
	},
});

export const removeReportLink: Action = defineAction({
	destructiveLabel: "Stopp delingen",
	description:
		"Stopp delingen av en rapport som er sendt. Lenken bedriften har fått, slutter å virke.",
	input: z.object(eventTarget),
	isAllowed: allowInternals,
	plan: async (ctx, target) => {
		const { event, report, version } = await requireReport(ctx, target);
		return {
			title: "Stopp delingen av rapporten",
			changes: listValues({
				Arrangement: event.title,
				"Sendt til": report.recipientEmail,
				"Lenken bedriften har fått": "Slutter å virke",
			}),
			path: getReportPath(event),
			save: () => ctx.runMutation(mutations.revoke, version),
		};
	},
});
