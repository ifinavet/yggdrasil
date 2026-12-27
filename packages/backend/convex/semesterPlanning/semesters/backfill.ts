import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { requireRole, superAdminRoles } from "../../auth/accessRights";
import { hideDeletedFromWriter, withDeleted } from "../../deletions/database";
import { mutation, query } from "../../functions";
import { migrations } from "../../migrations";
import { semesterForEvent } from "./helper";

const MAX_COUNTED = 1000;

export const linkEvents = migrations.define({
	table: "events",
	migrateOne: async (ctx, { semesterId, eventStart }) => {
		if (semesterId) return;
		const visible = { ...ctx, db: hideDeletedFromWriter(ctx.db) };
		return { semesterId: await semesterForEvent(visible, eventStart) };
	},
});

export const dropPeriods = migrations.define({
	table: "semesters",
	migrateOne: (_ctx, { firstDate, lastDate }) => {
		if (firstDate !== undefined || lastDate !== undefined)
			return { firstDate: undefined, lastDate: undefined };
	},
});

const STEPS = [
	internal.semesterPlanning.semesters.backfill.linkEvents,
	internal.semesterPlanning.semesters.backfill.dropPeriods,
];

export const runAll = mutation({
	args: {},
	returns: v.null(),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		await migrations.runSerially(ctx, STEPS);
		return null;
	},
});

export const pending = query({
	args: {},
	returns: v.object({ events: v.number(), semesters: v.number() }),
	handler: async (ctx) => {
		await requireRole(ctx, superAdminRoles);
		const db = withDeleted(ctx);
		const [events, semesters] = await Promise.all([
			db
				.query("events")
				.withIndex("by_semesterId_and_eventStart", (q) => q.eq("semesterId", undefined))
				.take(MAX_COUNTED),
			db.query("semesters").take(MAX_COUNTED),
		]);
		return {
			events: events.length,
			semesters: semesters.filter(
				({ firstDate, lastDate }) => firstDate !== undefined || lastDate !== undefined,
			).length,
		};
	},
});
