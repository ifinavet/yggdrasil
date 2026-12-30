import { EVENT_SEMESTERS } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { adminRoles, requireRole } from "../auth/accessRights";
import { isActiveSponsor } from "../companies/sponsorship";
import { isArchivedEvent } from "../events/archive/helper";
import { loadSemesterEvents } from "../events/helper";
import { mutation, query } from "../functions";
import { buildLiteralUnion } from "../lib/validators";
import { recordChange } from "./helpers";
import { resolveEventProduct } from "./sales";

export const MAX_TAGGED_PER_BATCH = 200;

export const eventsForTagging = query({
	args: { semester: buildLiteralUnion(EVENT_SEMESTERS), year: v.number() },
	handler: async (ctx, { semester, year }) => {
		await requireRole(ctx, adminRoles);
		const events = await loadSemesterEvents(ctx, semester, year);
		return await Promise.all(
			events
				.filter((event) => event.published && !isArchivedEvent(event))
				.map(async (event) => {
					const company = await ctx.db.get(event.hostingCompany);
					return {
						_id: event._id,
						title: event.title,
						eventStart: event.eventStart,
						participationLimit: event.participationLimit,
						companyName: company?.name ?? null,
						mainSponsor: isActiveSponsor(company, event.eventStart),
						product: event.product ?? null,
						productGuessed: event.productGuessed ?? false,
					};
				}),
		);
	},
});

export const bulkAssignEventProduct = mutation({
	args: { eventIds: v.array(v.id("events")), productId: v.id("products") },
	handler: async (ctx, { eventIds, productId }) => {
		const admin = await requireRole(ctx, adminRoles);
		if (eventIds.length === 0 || eventIds.length > MAX_TAGGED_PER_BATCH) {
			throw new ConvexError(`Velg mellom 1 og ${MAX_TAGGED_PER_BATCH} arrangementer.`);
		}

		const fields = await resolveEventProduct(ctx, productId);
		for (const eventId of eventIds) {
			const event = await ctx.db.get(eventId);
			if (!event) throw new ConvexError("Arrangementet ble ikke funnet.");
			await ctx.db.patch(
				eventId,
				event.product?.productId === productId ? { productGuessed: undefined } : fields,
			);
		}

		await recordChange(ctx, {
			productId,
			changedBy: admin._id,
			action: "assigned",
			changes: [{ field: "assignedEvents", after: JSON.stringify(eventIds.length) }],
		});
		return eventIds.length;
	},
});
