import { admissionsChannelNames } from "@workspace/shared/slack/channels";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation } from "../_generated/server";
import schema from "../schema";
import { requireMutablePeriod } from "./access";
import { startDelivery } from "./delivery/workflow";
import { activePublishInterviewIds } from "./lifecycle";
import { validateInterviewers } from "./mutations";
import { scheduledInterviews, submittedApplications } from "./queries";
import {
	assertNoScheduleConflicts,
	MAX_APPLICATIONS,
	MAX_ROUNDS,
	validatePeriodWindow, validateRoom,
	validateSettings,
} from "./rules";
import { interviewerSelection } from "./schema";

const settings = schema
	.doc("admissionPeriods")
	.pick(
		"applicationStartAt", "applicationEndAt","duration",
		"buffer",
		"breakEvery",
		"breakMinutes",
		"lunch",
		"room",
		"additionalRooms",
		"dayStart",
		"dayEnd",
	)
	.partial();

function requireRevision(period: Doc<"admissionPeriods">, revision: number) {
	if (period.revision !== revision)
		throw new ConvexError("Opptaket er endret av noen andre. Oppdater siden og prøv igjen.");
}

export const updateSettings = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		settings,
		interviewers: v.optional(v.array(interviewerSelection)),
	},
	handler: async (ctx, args) => {
		const period = await requireMutablePeriod(ctx, args.periodId);
		requireRevision(period, args.expectedRevision);
		const next = { ...period, ...args.settings };
		validateSettings(next);
		if(period.applicationStartAt!==next.applicationStartAt || period.applicationEndAt!==next.applicationEndAt) {
			const now=Date.now();
			validatePeriodWindow(next,now);
			if(period.applicationEndAt<=now || next.applicationEndAt<=now) throw new ConvexError("Søknadsfristen må endres før den utløper og ligge frem i tid.");
			if(period.applicationStartAt!==next.applicationStartAt) {
				if(period.applicationStartAt<=now || next.applicationStartAt<now) throw new ConvexError("Åpningstiden kan bare endres før opptaket åpner.");
				if(admissionsChannelNames(period.applicationStartAt, period._id).name !== admissionsChannelNames(next.applicationStartAt,period._id).name)
				throw new ConvexError("Velg en åpningsdato i samme semester som opptaket.");
			}
		}
		const { interviewers } = args;
		let membershipChanged = false;
		if (interviewers) {
			await validateInterviewers(ctx, interviewers);
			if (
				interviewers.some(
					(person) =>
						person.selectedCalendarIds.length > 30 ||
						person.selectedCalendarIds.some((id) => !id.trim() || id.length > 320),
				)
			)
				throw new ConvexError("Velg gyldige kalendere, maksimalt 30 per intervjuer.");
			const nextInterviewerIds = new Set(interviewers.map((person) => person.userId));
			membershipChanged =
				nextInterviewerIds.size !== period.interviewers.length ||
				period.interviewers.some((person) => !nextInterviewerIds.has(person.userId));
			const removedInterviewerIds = new Set(
				period.interviewers
					.filter((person) => !nextInterviewerIds.has(person.userId))
					.map((person) => person.userId),
			);
			if (removedInterviewerIds.size) {
				const scheduled = await scheduledInterviews(ctx, period._id, MAX_APPLICATIONS + 1);
				if (
					scheduled.some(
						(interview) =>
							interview.endAt > Date.now() &&
							interview.interviewerIds.some((id) => removedInterviewerIds.has(id)),
					)
				)
					throw new ConvexError(
						"Intervjuere kan ikke fjernes når de er tildelt publiserte intervjuer eller utkast. Flytt intervjuene først.",
					);
			}
		}
		const changes = {
			...args.settings,
			room: next.room.trim(),
			...(interviewers && { interviewers }),
		};
		if (
			Object.entries(changes).every(
				([key, value]) =>
					JSON.stringify(value) ===
					JSON.stringify(
						key === "additionalRooms"
							? (period.additionalRooms ?? [])
							: period[key as keyof typeof changes],
					),
			)
		)
			return;
		const upcoming=(await scheduledInterviews(ctx,period._id)).filter(interview=>interview.endAt>Date.now());
		if (upcoming.length && (next.duration!==period.duration || next.breakEvery!==period.breakEvery || next.breakMinutes!==period.breakMinutes || next.dayStart!==period.dayStart || next.dayEnd!==period.dayEnd || next.lunch!==period.lunch))
			throw new ConvexError("Endringen påvirker planlagte intervjuer. Fjern utkastene eller flytt intervjuene først.");
		if(next.buffer!==period.buffer) assertNoScheduleConflicts(upcoming,next.buffer);
		const revision = period.revision + 1;
		await ctx.db.patch(period._id, {
			...changes,
			revision,
		});
		if (membershipChanged)
			await startDelivery(ctx, {
				kind: "sync_channel",
				periodId: period._id,
				revision,
				idempotencyKey: `sync-channel:${period._id}:${revision}`,
				dueAt: Date.now(),
			});
	},
});

export const assignRooms = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		applicationIds: v.array(v.id("admissionApplications")),
		room: v.string(),
	},
	handler: async (ctx, args) => {
		const period = await requireMutablePeriod(ctx, args.periodId);
		requireRevision(period, args.expectedRevision);
		const room = args.room.trim();
		validateRoom(room);
		const selected = new Set(args.applicationIds);
		if (!selected.size || selected.size > MAX_APPLICATIONS)
			throw new ConvexError("Velg intervjuer først.");
		const interviews = await scheduledInterviews(ctx, period._id, MAX_APPLICATIONS + 1);
		if (
			interviews.length > MAX_APPLICATIONS ||
			[...selected].some((id) => !interviews.some((row) => row.applicationId === id))
		)
			throw new ConvexError("Et valgt intervju finnes ikke i dette opptaket.");
		const proposed = interviews.map((row) =>
			selected.has(row.applicationId) ? { ...row, room } : row,
		);
		assertNoScheduleConflicts(proposed, period.buffer, 0, true);
		const changed = interviews.filter(
			(row) => selected.has(row.applicationId) && row.room !== room,
		);
		if (!changed.length) return;
		const publishing = await activePublishInterviewIds(ctx, period._id);
		if (changed.some((row) => publishing.has(row._id)))
			throw new ConvexError("Vent til intervjuet er publisert før du bytter rom.");
		const hasDraft = interviews.some(
			(row) => row.publishedAt === undefined && !publishing.has(row._id),
		);
		await Promise.all(
			changed.map(async (row) => {
				const revision = row.revision + 1;
				await ctx.db.patch(row._id, {
					room,
					manualRoom: true,
					revision,
					publishedAt: undefined,
				});
				if (row.publishedAt !== undefined)
					await startDelivery(ctx, {
						kind: "publish",
						periodId: period._id,
						applicationId: row.applicationId,
						interviewId: row._id,
						revision,
						idempotencyKey: `publish:${row._id}:${revision}`,
						dueAt: Date.now(),
						rescheduled: true,
						roomChangedOnly: true,
					});
			}),
		);
		await ctx.db.patch(period._id, {
			revision: period.revision + 1,
			status: hasDraft ? "open" : "published",
		});
	},
});

export const changeRound = mutation({
	args: {
		periodId: v.id("admissionPeriods"),
		expectedRevision: v.number(),
		direction: v.union(v.literal("next"), v.literal("previous")),
		expectedCandidates: v.array(
			v.object({
				applicationId: v.id("admissionApplications"),
				decisionRevision: v.number(),
			}),
		),
	},
	handler: async (ctx, args) => {
		const period = await requireMutablePeriod(ctx, args.periodId);
		requireRevision(period, args.expectedRevision);
		const applications = await submittedApplications(ctx, period._id, MAX_APPLICATIONS + 1);
		if (applications.length > MAX_APPLICATIONS)
			throw new ConvexError("For mange kandidater i opptaket.");

		const expected = new Map(
			args.expectedCandidates.map((row) => [row.applicationId, row.decisionRevision]),
		);
		if (
			expected.size !== applications.length ||
			applications.some((app) => expected.get(app._id) !== app.decisionRevision)
		)
			throw new ConvexError("Kandidatlisten er endret. Kontroller utvalget på nytt.");
		const previous = period.roundHistory.at(-1);
		if (args.direction === "previous" && !previous)
			throw new ConvexError("Du er allerede i første runde.");
		if (args.direction === "next") {
			if (period.roundHistory.length >= MAX_ROUNDS)
				throw new ConvexError("Maksimalt antall runder er nådd.");
			if (!applications.some((app) => app.decision === "shortlist"))
				throw new ConvexError("Flytt kandidater til Videre først.");
		}
		await Promise.all(
			applications.map(async (app) => {
				const decision = roundDecision(app, args.direction, previous);
				if (decision !== app.decision)
					await ctx.db.patch(app._id, {
						decision,
						revision: app.revision + 1,
						decisionRevision: app.decisionRevision + 1,
					});
			}),
		);
		await ctx.db.patch(period._id, {
			revision: period.revision + 1,
			roundHistory:
				args.direction === "previous"
					? period.roundHistory.slice(0, -1)
					: [
							...period.roundHistory,
							{
								decisions: applications.map((app) => ({
									applicationId: app._id,
									decision: app.decision,
								})),
							},
						],
		});
	},
});

function roundDecision(
	app: Doc<"admissionApplications">,
	direction: "next" | "previous",
	previous: Doc<"admissionPeriods">["roundHistory"][number] | undefined,
): Doc<"admissionApplications">["decision"] {
	if (
		app.decisionSentAt !== undefined ||
		app.decisionQueuedAt !== undefined ||
		app.decision === "accepted" ||
		app.offerStatus !== "none"
	)
		return app.decision;
	if (direction === "previous")
		return (
			previous?.decisions.find((row) => row.applicationId === app._id)?.decision ?? app.decision
		);
	if (app.decision === "shortlist") return "pending";
	return app.decision === "pending" ? "rejected" : app.decision;
}

export const setHidden = mutation({
	args: { periodId: v.id("admissionPeriods"), hidden: v.boolean() },
	handler: async (ctx, { periodId, hidden }) => {
		const period = await requireMutablePeriod(ctx, periodId);
		await ctx.db.patch(period._id, { hidden });
	},
});
