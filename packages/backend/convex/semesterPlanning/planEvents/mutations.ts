import { ConvexError, v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { deletionReceipt, softDelete } from "../../deletions/softDelete";
import { mutation } from "../../functions";
import { requireSemesterPlanner } from "../access";
import { requireEditorActor } from "../applicationLifecycle";
import {
	eventsInSemesterRange,
	refuseIfSemesterClosed,
	requireSemester,
} from "../semesters/helper";
import { eventDate, isEventPlanned } from "./helper";

function requireRange(
	semester: Doc<"semesters">,
): asserts semester is Doc<"semesters"> & { firstDate: string; lastDate: string } {
	if (!semester.firstDate || !semester.lastDate) {
		throw new ConvexError("Sett første og siste dato under Innstillinger først.");
	}
}

export const addEvent = mutation({
	args: { semesterId: v.id("semesters"), eventId: v.id("events") },
	returns: v.null(),
	handler: async (ctx, { semesterId, eventId }) => {
		const actor = await requireEditorActor(ctx);

		const semester = await requireSemester(ctx, semesterId);
		refuseIfSemesterClosed(semester);
		requireRange(semester);

		const event = await ctx.db.get(eventId);
		if (!event) throw new ConvexError("Arrangementet ble ikke funnet.");
		const date = eventDate(event);
		if (date < semester.firstDate || date > semester.lastDate) {
			throw new ConvexError("Arrangementet er ikke i semesterets periode.");
		}
		if (await isEventPlanned(ctx, eventId)) {
			throw new ConvexError("Arrangementet er allerede i en semesterplan.");
		}

		await ctx.db.insert("semesterPlanEvents", { semesterId, eventId, addedBy: actor.userId });
		return null;
	},
});

export const removeEvent = mutation({
	args: { planEventId: v.id("semesterPlanEvents") },
	returns: deletionReceipt,
	handler: async (ctx, { planEventId }) => {
		const user = await requireSemesterPlanner(ctx);

		const planEvent = await ctx.db.get(planEventId);
		if (!planEvent) throw new ConvexError("Arrangementet er ikke i planen.");
		refuseIfSemesterClosed(await requireSemester(ctx, planEvent.semesterId));

		return await softDelete(ctx, {
			kind: "planEvent",
			actor: user._id,
			rows: { semesterPlanEvents: [planEvent] },
		});
	},
});

export const importFromCalendar = mutation({
	args: { semesterId: v.id("semesters") },
	returns: v.object({ added: v.number(), skipped: v.number() }),
	handler: async (ctx, { semesterId }) => {
		const actor = await requireEditorActor(ctx);

		const semester = await requireSemester(ctx, semesterId);
		refuseIfSemesterClosed(semester);
		requireRange(semester);

		let added = 0;
		let skipped = 0;
		for (const event of await eventsInSemesterRange(ctx, semester)) {
			if (await isEventPlanned(ctx, event._id)) {
				skipped++;
				continue;
			}
			await ctx.db.insert("semesterPlanEvents", {
				semesterId,
				eventId: event._id,
				addedBy: actor.userId,
			});
			added++;
		}

		return { added, skipped };
	},
});
