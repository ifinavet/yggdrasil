import { getOsloDay } from "@workspace/shared/time";
import { matchesSearch } from "@workspace/shared/utils";
import { z } from "zod";
import type { QueryCtx } from "../functions";

const MAX_EVENTS = 300;

export const RECENT_DAYS = 60;
export const eventSearchInput = z
	.string()
	.trim()
	.min(1)
	.max(200)
	.describe("Ord fra tittelen, eller bedriftens navn.");

export async function searchEvents(
	ctx: QueryCtx,
	{ event, eventDate }: { event: string; eventDate?: string },
	earliestStart: number,
) {
	const candidates = await ctx.db
		.query("events")
		.withIndex("by_eventStart", (q) => q.gte("eventStart", earliestStart))
		.take(MAX_EVENTS);
	const sameDayEvents = candidates.filter(
		({ eventStart }) => !eventDate || getOsloDay(eventStart) === eventDate,
	);
	const matches = await Promise.all(
		sameDayEvents.map(async (candidate) => {
			const company = await ctx.db.get(candidate.hostingCompany);
			return matchesSearch([candidate.title, company?.name ?? ""], event) ? [candidate] : [];
		}),
	);
	return matches.flat();
}
