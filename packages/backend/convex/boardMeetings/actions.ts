"use node";

import { formatDay } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { action, internalAction } from "../functions";
import { isDirectoryDisabled, readGoogleConfig, readSlackConfig } from "../iam/config";
import { createSlackClient } from "../iam/slack";
import { createGoogleDocsClient } from "./googleDocs";
import type { NoticeJob } from "./notices";
import { externalResource } from "./schema";

const externalResources = v.array(externalResource);

const formatMinutesTitle = (date: string) => `Styremøte ${formatDay(date, "numericNoYear")}`;
const formatDateLine = (date: string) => `Dato: ${formatDay(date, "numericNoYear")}`;
const formatSecretaryLine = (name = "") => `Referent: ${name}`.trim();

function requireDocs() {
	const config = isDirectoryDisabled() ? null : readGoogleConfig();
	if (!config) throw new ConvexError("Google er ikke koblet til Bifrost her.");
	return createGoogleDocsClient(config);
}

function requireSlack() {
	const config = isDirectoryDisabled() ? null : readSlackConfig();
	if (!config) throw new ConvexError("Slack er ikke koblet til Bifrost her.");
	return createSlackClient(config);
}

function formatErrorMessage(error: unknown) {
	if (error instanceof ConvexError) return String(error.data);
	return error instanceof Error ? error.message : "Ukjent feil.";
}

async function prepareMinutes(job: NoticeJob): Promise<string> {
	const { plan, announced, docId, previousMinutes, secretary, announcedSecretary } = job;
	if (docId) {
		if (!announced || plan.cancelled) return docId;
		const changes = [
			{ find: formatDateLine(announced.date), replace: formatDateLine(plan.date) },
			{ find: formatSecretaryLine(announcedSecretary), replace: formatSecretaryLine(secretary) },
		].filter(({ find, replace }) => find !== replace);
		if (changes.length > 0)
			await requireDocs().updateMinutes(docId, formatMinutesTitle(plan.date), changes);
		return docId;
	}
	const previousTitle = previousMinutes ? formatMinutesTitle(previousMinutes.date) : "";
	return await requireDocs().createMinutes({
		meetingId: job.meetingId,
		title: formatMinutesTitle(plan.date),
		folders: job.folders,
		templateId: job.templateId,
		replacements: [
			{ find: "Dato:", replace: formatDateLine(plan.date) },
			{ find: "Ordstyrer:", replace: `Ordstyrer: ${job.chair}` },
			{ find: "Referent:", replace: formatSecretaryLine(secretary) },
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
				error: formatErrorMessage(error),
			});
		}
	},
});

export const listOptions = action({
	args: {},
	returns: v.object({
		channels: externalResources,
		templates: externalResources,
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
				result.status === "rejected" ? [formatErrorMessage(result.reason)] : [],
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
