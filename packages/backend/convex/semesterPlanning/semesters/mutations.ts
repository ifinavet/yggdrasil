import { CONFIRM_EMAIL_LIMITS } from "@workspace/shared/semester/confirm-email";
import { semesterName } from "@workspace/shared/semester/labels";
import {
	MAX_SEMESTER_YEAR,
	MAX_TERMS_FILE_BYTES,
	MIN_SEMESTER_YEAR,
} from "@workspace/shared/semester/limits";
import {
	isClockTime,
	isIsoDate,
	nextTermAfter,
	osloToday,
	presentationDaysBetween,
	type SemesterRef,
	termOfDay,
} from "@workspace/shared/time";
import { isHttpUrl } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { purge } from "../../deletions/database";
import { deletionReceipt, softDelete } from "../../deletions/softDelete";
import { internalMutation, type MutationCtx, mutation } from "../../functions";
import { requireSemesterPlanner } from "../access";
import { findActiveApplicationOnDate, requireEditorActor } from "../applicationLifecycle";
import { listConfirmations } from "../applications/confirmation";
import { findCompanyProfile, listApplicationsInSemester } from "../applications/helper";
import { ensureDraftEvent, proposeNavetTeams } from "../events";
import { isUnsettledApplicationStatus } from "../rules";
import { applicationPeriodStatus, semesterTerm } from "../schema";
import {
	findSemester,
	listSemesterDates,
	refuseIfSemesterClosed,
	requireSemester,
	settingsFromLatestSemester,
} from "./helper";

function requireIsoDate(value: string, label: string): void {
	if (!isIsoDate(value)) throw new ConvexError(`${label} må være en gyldig dato (ÅÅÅÅ-MM-DD).`);
}

async function insertDraftSemester(
	ctx: MutationCtx,
	year: number,
	term: Doc<"semesters">["term"],
): Promise<Id<"semesters">> {
	return ctx.db.insert("semesters", {
		year,
		term,
		status: "draft",
		...(await settingsFromLatestSemester(ctx)),
	});
}

export const create = mutation({
	args: { year: v.number(), term: semesterTerm },
	returns: v.id("semesters"),
	handler: async (ctx, { year, term }) => {
		await requireSemesterPlanner(ctx);

		if (!Number.isInteger(year) || year < MIN_SEMESTER_YEAR || year > MAX_SEMESTER_YEAR) {
			throw new ConvexError("Oppgi et gyldig år.");
		}
		if (await findSemester(ctx, year, term)) {
			throw new ConvexError(`${semesterName(term, year)} finnes allerede.`);
		}

		return insertDraftSemester(ctx, year, term);
	},
});

export const setRange = mutation({
	args: { semesterId: v.id("semesters"), firstDate: v.string(), lastDate: v.string() },
	returns: v.null(),
	handler: async (ctx, { semesterId, firstDate, lastDate }) => {
		await requireSemesterPlanner(ctx);

		const semester = await requireSemester(ctx, semesterId);
		refuseIfSemesterClosed(semester);
		requireIsoDate(firstDate, "Første dato");
		requireIsoDate(lastDate, "Siste dato");
		if (firstDate > lastDate) {
			throw new ConvexError("Første dato må være før siste dato.");
		}

		const wanted = new Set(presentationDaysBetween(firstDate, lastDate));
		if (wanted.size === 0) {
			throw new ConvexError("Perioden har ingen tirsdager eller torsdager.");
		}

		const existing = await listSemesterDates(ctx, semesterId);
		const removed = existing.filter((date) => !wanted.has(date.date));
		for (const date of removed) {
			const holder = await findActiveApplicationOnDate(ctx, semesterId, date.date);
			if (holder) {
				throw new ConvexError(
					`${date.date} er gitt til ${holder.registry.name}. Flytt søknaden før du endrer perioden.`,
				);
			}
		}

		const kept = new Set(existing.map((date) => date.date));
		await Promise.all(removed.map((date) => purge(ctx, date._id)));
		await Promise.all(
			[...wanted]
				.filter((date) => !kept.has(date))
				.map((date) => ctx.db.insert("semesterDates", { semesterId, date })),
		);
		await ctx.db.patch(semesterId, { firstDate, lastDate });

		return null;
	},
});

export const updateSettings = mutation({
	args: {
		semesterId: v.id("semesters"),
		applicationDeadline: v.optional(v.string()),
		hardDeadline: v.optional(v.boolean()),
		infoText: v.optional(v.string()),
		termsUrl: v.optional(v.string()),
		defaultEventStartTime: v.optional(v.string()),
		confirmEmailSubject: v.optional(v.string()),
		confirmEmailText: v.optional(v.string()),
	},
	returns: v.null(),
	handler: async (
		ctx,
		{
			semesterId,
			applicationDeadline,
			hardDeadline,
			infoText,
			termsUrl,
			defaultEventStartTime,
			confirmEmailSubject,
			confirmEmailText,
		},
	) => {
		await requireSemesterPlanner(ctx);

		const semester = await requireSemester(ctx, semesterId);
		refuseIfSemesterClosed(semester);

		if (applicationDeadline !== undefined) requireIsoDate(applicationDeadline, "Søknadsfristen");
		if (termsUrl !== undefined && termsUrl !== "" && !isHttpUrl(termsUrl)) {
			throw new ConvexError("Lenken til standardvilkårene er ugyldig.");
		}
		if (defaultEventStartTime && !isClockTime(defaultEventStartTime)) {
			throw new ConvexError("Starttiden må være et gyldig klokkeslett (TT:MM).");
		}
		if (confirmEmailSubject && confirmEmailSubject.trim().length > CONFIRM_EMAIL_LIMITS.subject) {
			throw new ConvexError(`Emnet kan ha høyst ${CONFIRM_EMAIL_LIMITS.subject} tegn.`);
		}
		if (confirmEmailText && confirmEmailText.trim().length > CONFIRM_EMAIL_LIMITS.text) {
			throw new ConvexError(`Teksten kan ha høyst ${CONFIRM_EMAIL_LIMITS.text} tegn.`);
		}

		const text = (value: string | undefined) => (value === "" ? undefined : value);
		await ctx.db.patch(semesterId, {
			...(applicationDeadline !== undefined ? { applicationDeadline } : {}),
			...(hardDeadline !== undefined ? { hardDeadline } : {}),
			...(infoText !== undefined ? { infoText: text(infoText) } : {}),
			...(termsUrl !== undefined ? { termsUrl: text(termsUrl) } : {}),
			...(defaultEventStartTime !== undefined
				? { defaultEventStartTime: text(defaultEventStartTime) }
				: {}),
			...(confirmEmailSubject !== undefined
				? { confirmEmailSubject: text(confirmEmailSubject.trim()) }
				: {}),
			...(confirmEmailText !== undefined
				? { confirmEmailText: text(confirmEmailText.trim()) }
				: {}),
		});

		return null;
	},
});

export const setDateClosed = mutation({
	args: { dateId: v.id("semesterDates"), label: v.union(v.string(), v.null()) },
	returns: v.null(),
	handler: async (ctx, { dateId, label }) => {
		await requireSemesterPlanner(ctx);

		const date = await ctx.db.get(dateId);
		if (!date) throw new ConvexError("Datoen ble ikke funnet.");
		refuseIfSemesterClosed(await requireSemester(ctx, date.semesterId));

		if (label === null) {
			await ctx.db.patch(dateId, { closedLabel: undefined });
			return null;
		}

		const holder = await findActiveApplicationOnDate(ctx, date.semesterId, date.date);
		if (holder) {
			throw new ConvexError(`Datoen er gitt til ${holder.registry.name}. Flytt søknaden først.`);
		}

		await ctx.db.patch(dateId, { closedLabel: label.trim() });
		return null;
	},
});

export const setStatus = mutation({
	args: { semesterId: v.id("semesters"), status: applicationPeriodStatus },
	returns: v.null(),
	handler: async (ctx, { semesterId, status }) => {
		await requireSemesterPlanner(ctx);

		const semester = await requireSemester(ctx, semesterId);
		if (status === "open") {
			if (!semester.firstDate || !semester.lastDate || !semester.applicationDeadline) {
				throw new ConvexError(
					"Sett første dato, siste dato og søknadsfrist før du åpner semesteret.",
				);
			}
			const openDates = (await listSemesterDates(ctx, semesterId)).filter(
				(date) => date.closedLabel === undefined,
			);
			if (openDates.length === 0) {
				throw new ConvexError("Semesteret har ingen åpne datoer.");
			}
			if (semester.lastDate < osloToday(Date.now())) {
				throw new ConvexError("Semesteret er over og kan ikke åpnes.");
			}
		}

		await ctx.db.patch(semesterId, { status });
		if (status === "open" && semester.status !== "open") {
			await ctx.scheduler.runAfter(
				0,
				internal.semesterPlanning.interest.emails.notifyApplicationsOpen,
				{ semesterId },
			);
		}
		return null;
	},
});

export const finalizePlan = mutation({
	args: { semesterId: v.id("semesters") },
	returns: v.object({
		created: v.number(),
		missingProfile: v.array(v.string()),
		waiting: v.number(),
	}),
	handler: async (ctx, { semesterId }) => {
		const actor = await requireEditorActor(ctx);

		const semester = await requireSemester(ctx, semesterId);
		const applications = await listApplicationsInSemester(ctx, semesterId);
		const waiting = applications.filter((application) =>
			isUnsettledApplicationStatus(application.status),
		).length;
		if (!semester.defaultEventStartTime) {
			throw new ConvexError("Sett starttid for arrangementer i innstillingene først.");
		}

		let created = 0;
		const missingProfile: string[] = [];
		const confirmed = applications.filter(({ status }) => status === "confirmed");
		for (const application of await proposeNavetTeams(ctx, semester, confirmed)) {
			const { name } = application.registry;
			if (!application.eventId && !(await findCompanyProfile(ctx, application))) {
				missingProfile.push(name);
				continue;
			}
			try {
				if ((await ensureDraftEvent(ctx, application, actor)) !== application.eventId) created++;
			} catch (error) {
				if (error instanceof ConvexError) throw new ConvexError(`${name}: ${error.data}`);
				throw error;
			}
		}

		const finalized = semester.planFinalizedAt !== undefined;
		if (waiting === 0 && !finalized) {
			await ctx.db.patch(semesterId, {
				planFinalizedAt: Date.now(),
				planFinalizedBy: actor.userId,
			});
		}
		if (waiting > 0 && finalized) {
			await ctx.db.patch(semesterId, { planFinalizedAt: undefined, planFinalizedBy: undefined });
		}

		return { created, missingProfile, waiting };
	},
});

export const unfinalizePlan = mutation({
	args: { semesterId: v.id("semesters") },
	returns: v.null(),
	handler: async (ctx, { semesterId }) => {
		await requireSemesterPlanner(ctx);
		await requireSemester(ctx, semesterId);

		await ctx.db.patch(semesterId, { planFinalizedAt: undefined, planFinalizedBy: undefined });
		return null;
	},
});

const DELETE_LIMIT = 500;

async function takeAll<T>(rows: { take: (n: number) => Promise<T[]> }): Promise<T[]> {
	const found = await rows.take(DELETE_LIMIT + 1);
	if (found.length > DELETE_LIMIT) {
		throw new ConvexError("Semesteret er for stort til å slettes herfra.");
	}
	return found;
}

export const deleteSemester = mutation({
	args: { semesterId: v.id("semesters") },
	returns: deletionReceipt,
	handler: async (ctx, { semesterId }) => {
		const user = await requireSemesterPlanner(ctx);
		const semester = await requireSemester(ctx, semesterId);
		if (semester.status === "open") {
			throw new ConvexError("Steng semesteret for søknader før du sletter det.");
		}

		const application = await ctx.db
			.query("companyApplications")
			.withIndex("by_semesterId_and_status", (q) => q.eq("semesterId", semesterId))
			.first();
		if (application) {
			throw new ConvexError("Semesteret har søknader og kan ikke slettes.");
		}

		const pending = await takeAll(
			ctx.db
				.query("pendingCompanyApplications")
				.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId)),
		);
		const confirmations = await Promise.all(
			pending.map((row) => listConfirmations(ctx.db, row._id)),
		);

		const [dates, planEvents] = await Promise.all([
			takeAll(
				ctx.db
					.query("semesterDates")
					.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", semesterId)),
			),
			takeAll(
				ctx.db
					.query("semesterPlanEvents")
					.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId)),
			),
		]);

		return await softDelete(ctx, {
			kind: "semester",
			actor: user._id,
			rows: {
				semesters: [semester],
				semesterDates: dates,
				semesterPlanEvents: planEvents,
				pendingCompanyApplications: pending,
				companyApplicationConfirmations: confirmations.flat(),
			},
		});
	},
});

export const rolloverSemesters = internalMutation({
	args: { now: v.optional(v.number()) },
	returns: v.object({
		createdSemesterIds: v.array(v.id("semesters")),
		closedSemesters: v.number(),
	}),
	handler: async (ctx, { now }) => {
		const today = osloToday(now ?? Date.now());
		const wanted: SemesterRef[] = [termOfDay(today), nextTermAfter(today)];

		const createdSemesterIds: Id<"semesters">[] = [];
		for (const { year, term } of wanted) {
			if (await findSemester(ctx, year, term)) continue;
			createdSemesterIds.push(await insertDraftSemester(ctx, year, term));
		}

		const open = await ctx.db
			.query("semesters")
			.withIndex("by_status", (q) => q.eq("status", "open"))
			.collect();
		const finished = open.filter((semester) => semester.lastDate && semester.lastDate < today);
		await Promise.all(finished.map((semester) => ctx.db.patch(semester._id, { status: "closed" })));

		return { createdSemesterIds, closedSemesters: finished.length };
	},
});

export const generateTermsUploadUrl = mutation({
	args: {},
	returns: v.string(),
	handler: async (ctx) => {
		await requireSemesterPlanner(ctx);
		return await ctx.storage.generateUploadUrl();
	},
});

/**
 * Sets the semester's standard terms to an uploaded PDF, shown to companies in Hugin, or removes
 * them with null. The previous file is kept, since a newer semester may have inherited it.
 *
 * @param {Id<"semesters">} semesterId - The semester.
 * @param {Id<"_storage"> | null} fileId - The uploaded PDF, or null.
 *
 * @throws - An error if the caller is not an editor, the semester is closed, or the file is not a
 * PDF within the size limit.
 * @returns {null} - Returns null when the terms are saved.
 */
export const setTermsFile = mutation({
	args: { semesterId: v.id("semesters"), fileId: v.union(v.id("_storage"), v.null()) },
	returns: v.null(),
	handler: async (ctx, { semesterId, fileId }) => {
		await requireSemesterPlanner(ctx);
		const semester = await requireSemester(ctx, semesterId);
		refuseIfSemesterClosed(semester);

		if (fileId) {
			const file = await ctx.db.system.get(fileId);
			const notPdf = file?.contentType !== undefined && file.contentType !== "application/pdf";
			if (!file || notPdf || file.size > MAX_TERMS_FILE_BYTES) {
				throw new ConvexError(
					`Standardvilkårene må være en PDF på høyst ${MAX_TERMS_FILE_BYTES / 1024 / 1024} MB.`,
				);
			}
		}
		await ctx.db.patch(semesterId, { termsFileId: fileId ?? undefined });
		return null;
	},
});
