"use node";

import { formatOsloDate, osloDateTimeToEpoch } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalAction } from "../functions";
import { directoriesDisabled, googleConfig, slackConfig } from "../iam/config";
import { slackClient } from "../iam/slack";
import { googleDocsClient } from "./googleDocs";
import type { NoticeJob } from "./notices";
import { linkedItem } from "./schema";

const linkedItems = v.array(linkedItem);

const shortDay = (date: string) => formatOsloDate(osloDateTimeToEpoch(date, "12:00"), "dd.MM");
const minutesTitle = (date: string) => `Styremøte ${shortDay(date)}`;
const dateLine = (date: string) => `Dato: ${shortDay(date)}`;
const secretaryLine = (name = "") => `Referent: ${name}`.trim();

function requireDocs() {
	const config = directoriesDisabled() ? null : googleConfig();
	if (!config) throw new ConvexError("Google er ikke koblet til Bifrost her.");
	return googleDocsClient(config);
}

function requireSlack() {
	const config = directoriesDisabled() ? null : slackConfig();
	if (!config) throw new ConvexError("Slack er ikke koblet til Bifrost her.");
	return slackClient(config);
}

function errorMessage(error: unknown) {
	if (error instanceof ConvexError) return String(error.data);
	return error instanceof Error ? error.message : "Ukjent feil.";
}

async function prepareMinutes(job: NoticeJob): Promise<string> {
	const { plan, announced, docId, previousMinutes, secretary, announcedSecretary } = job;
	if (docId) {
		if (!announced || plan.cancelled) return docId;
		const changes = [
			{ find: dateLine(announced.date), replace: dateLine(plan.date) },
			{ find: secretaryLine(announcedSecretary), replace: secretaryLine(secretary) },
		].filter(({ find, replace }) => find !== replace);
		if (changes.length > 0)
			await requireDocs().updateMinutes(docId, minutesTitle(plan.date), changes);
		return docId;
	}
	const previousTitle = previousMinutes ? minutesTitle(previousMinutes.date) : "";
	return await requireDocs().createMinutes({
		meetingId: job.meetingId,
		title: minutesTitle(plan.date),
		folders: job.folders,
		templateId: job.templateId,
		replacements: [
			{ find: "Dato:", replace: dateLine(plan.date) },
			{ find: "Ordstyrer:", replace: `Ordstyrer: ${job.chair}` },
			{ find: "Referent:", replace: secretaryLine(secretary) },
			{ find: "{{styret}}", replace: job.board.map((name) => `${name}:`).join("\n\n") },
			{ find: "{{forrige møte}}", replace: previousTitle },
		],
		...(previousMinutes && { link: { text: previousTitle, docId: previousMinutes.docId } }),
	});
}

export const sendNotice = internalAction({
	args: { meetingId: v.id("boardMeetings") },
	returns: v.null(),
	handler: async (ctx, { meetingId }): Promise<void> => {
		const job: NoticeJob | null = await ctx.runMutation(internal.boardMeetings.notices.claim, {
			meetingId,
		});
		if (!job) return;
		try {
			const docId = await prepareMinutes(job);
			await ctx.runMutation(internal.boardMeetings.notices.complete, { job, docId });
		} catch (error) {
			await ctx.runMutation(internal.boardMeetings.notices.fail, {
				meetingId,
				error: errorMessage(error),
			});
		}
	},
});

export const listOptions = action({
	args: {},
	returns: v.object({
		channels: linkedItems,
		templates: linkedItems,
		problems: v.array(v.string()),
	}),
	handler: async (ctx) => {
		await ctx.runQuery(internal.boardMeetings.access.requireAccess, {});
		const [channels, templates] = await Promise.allSettled([
			(async () => requireSlack().listJoinedChannels())(),
			(async () => requireDocs().listTemplates())(),
		]);
		return {
			channels: channels.status === "fulfilled" ? [...channels.value] : [],
			templates: templates.status === "fulfilled" ? templates.value : [],
			problems: [channels, templates].flatMap((result) =>
				result.status === "rejected" ? [errorMessage(result.reason)] : [],
			),
		};
	},
});

export const readMinutes = action({
	args: { id: v.string() },
	returns: v.string(),
	handler: async (ctx, { id }): Promise<string> => {
		const docId: string | null = await ctx.runQuery(internal.boardMeetings.access.findMinutes, {
			id,
		});
		if (!docId) throw new ConvexError("Møtet har ikke noe dokument.");
		return await requireDocs().readMinutes(docId);
	},
});
