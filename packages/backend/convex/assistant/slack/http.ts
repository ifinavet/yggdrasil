import type { HttpRouter } from "convex/server";
import { internal } from "../../_generated/api";
import { httpAction } from "../../functions";
import { parseButtonRequest, parseEventRequest } from "./requests";
import { hasSlackSignature } from "./signature";
import { getPublicKeys } from "./token";
import { PUBLIC_KEYS_ROUTE, SLACK_ROUTE } from "./tokenProvider";

const EXTERNAL_NOTICE = "Jeg svarer ikke i kanaler som er delt med andre enn Navet.";

const refuse = () => new Response("Invalid signature", { status: 401 });
const acknowledge = () => new Response(null, { status: 200 });

export function registerAssistantSlackRoutes(http: HttpRouter) {
	http.route({
		path: `${SLACK_ROUTE}/events`,
		method: "POST",
		handler: httpAction(async (ctx, request) => {
			const body = await request.text();
			if (!(await hasSlackSignature(request.headers, body))) return refuse();
			const event = parseEventRequest(body);
			if (event?.challenge) return Response.json({ challenge: event.challenge });
			if (!event?.message) return acknowledge();
			const { channel, threadTs } = event.message;
			if (event.isExternal)
				await ctx.scheduler.runAfter(0, internal.assistant.slack.replies.sendNotice, {
					channel,
					threadTs,
					text: EXTERNAL_NOTICE,
				});
			else await ctx.runMutation(internal.assistant.slack.threads.receiveMessage, event.message);
			return acknowledge();
		}),
	});

	http.route({
		path: `${SLACK_ROUTE}/buttons`,
		method: "POST",
		handler: httpAction(async (ctx, request) => {
			const body = await request.text();
			if (!(await hasSlackSignature(request.headers, body))) return refuse();
			const click = parseButtonRequest(body);
			if (click)
				await ctx.scheduler.runAfter(0, internal.assistant.slack.replies.respondToProposal, click);
			return acknowledge();
		}),
	});

	http.route({
		path: PUBLIC_KEYS_ROUTE,
		method: "GET",
		handler: httpAction(() => {
			const keys = getPublicKeys();
			return Promise.resolve(
				keys ? Response.json(keys) : new Response("Not found", { status: 404 }),
			);
		}),
	});
}
