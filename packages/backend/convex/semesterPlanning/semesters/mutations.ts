import { CONFIRM_EMAIL_LIMITS } from "@workspace/shared/semester/confirm-email";
import { formatSemesterName } from "@workspace/shared/semester/labels";
import {
	MAX_SEMESTER_YEAR,
	MAX_TERMS_FILE_BYTES,
	MIN_SEMESTER_YEAR,
} from "@workspace/shared/semester/limits";
import {
	getDayTerm,
	getOsloDay,
	getSemesterPeriod,
	getUpcomingTerm,
	isClockTime,
	isIsoDate,
	type SemesterRef,
} from "@workspace/shared/time";
import { convertEmptyToUndefined, isHttpUrl } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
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
	insertDraftSemester,
	listSemesterDates,
	listSemesterEvents,
	requireEditableSemester,
	requireSemester,
} from "./helper";

function requireIsoDate(value: string, label: string): void {
	if (!isIsoDate(value)) throw new ConvexError(`${label} må være en gyldig dato (ÅÅÅÅ-MM-DD).`);
}

function requireMaxLength(value: string | undefined, label: string, limit: number): void {
	if (value && value.trim().length > limit) {
		throw new ConvexError(`${label} kan ha høyst ${limit} tegn.`);
	}
}

async function isProfileMissing(ctx: MutationCtx, application: Doc<"companyApplications">) {
	if (application.eventId || application.newCompany) return false;
	return !(await findCompanyProfile(ctx, application));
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
			throw new ConvexError(`${formatSemesterName(term, year)} finnes allerede.`);
		}

		return insertDraftSemester(ctx, { year, term });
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
		requireEditableSemester(semester);

		if (applicationDeadline !== undefined) requireIsoDate(applicationDeadline, "Søknadsfristen");
		if (termsUrl !== undefined && termsUrl !== "" && !isHttpUrl(termsUrl)) {
			throw new ConvexError("Lenken til standardvilkårene er ugyldig.");
		}
		if (defaultEventStartTime && !isClockTime(defaultEventStartTime)) {
			throw new ConvexError("Starttiden må være et gyldig klokkeslett (TT:MM).");
		}
		requireMaxLength(confirmEmailSubject, "Emnet", CONFIRM_EMAIL_LIMITS.subject);
		requireMaxLength(confirmEmailText, "Teksten", CONFIRM_EMAIL_LIMITS.text);

		await ctx.db.patch(semesterId, {
			...(applicationDeadline !== undefined ? { applicationDeadline } : {}),
			...(hardDeadline !== undefined ? { hardDeadline } : {}),
			...(infoText !== undefined ? { infoText: convertEmptyToUndefined(infoText) } : {}),
			...(termsUrl !== undefined ? { termsUrl: convertEmptyToUndefined(termsUrl) } : {}),
			...(defaultEventStartTime !== undefined
				? { defaultEventStartTime: convertEmptyToUndefined(defaultEventStartTime) }
				: {}),
			...(confirmEmailSubject !== undefined
				? { confirmEmailSubject: convertEmptyToUndefined(confirmEmailSubject.trim()) }
				: {}),
			...(confirmEmailText !== undefined
				? { confirmEmailText: convertEmptyToUndefined(confirmEmailText.trim()) }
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
		requireEditableSemester(await requireSemester(ctx, date.semesterId));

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
			if (!semester.applicationDeadline) {
				throw new ConvexError("Sett søknadsfrist før du åpner semesteret.");
			}
			const openDates = (await listSemesterDates(ctx, semesterId)).filter(
				(date) => date.closedLabel === undefined,
			);
			if (openDates.length === 0) {
				throw new ConvexError("Semesteret har ingen åpne datoer.");
			}
			if (getSemesterPeriod(semester).lastDate < getOsloDay(Date.now())) {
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
		const staffed = await proposeNavetTeams(ctx, semester, confirmed);
		const orderedApplications = [
			...staffed.filter(({ newCompany }) => newCompany),
			...staffed.filter(({ newCompany }) => !newCompany),
		];
		for (const application of orderedApplications) {
			const { name } = application.registry;
			if (await isProfileMissing(ctx, application)) {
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
	const semesterRows = await rows.take(DELETE_LIMIT + 1);
	if (semesterRows.length > DELETE_LIMIT) {
		throw new ConvexError("Semesteret er for stort til å slettes herfra.");
	}
	return semesterRows;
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
		if ((await listSemesterEvents(ctx, semesterId)).length > 0) {
			throw new ConvexError("Semesteret har arrangementer og kan ikke slettes.");
		}
		const admission = await ctx.db
			.query("admissionPeriods")
			.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId))
			.first();
		if (admission) throw new ConvexError("Semesteret har opptak og kan ikke slettes.");

		const pending = await takeAll(
			ctx.db
				.query("pendingCompanyApplications")
				.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId)),
		);
		const confirmations = await Promise.all(
			pending.map((row) => listConfirmations(ctx.db, row._id)),
		);

		const dates = await takeAll(
			ctx.db
				.query("semesterDates")
				.withIndex("by_semesterId_and_date", (q) => q.eq("semesterId", semesterId)),
		);

		return await softDelete(ctx, {
			kind: "semester",
			actor: user._id,
			rows: {
				semesters: [semester],
				semesterDates: dates,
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
		const today = getOsloDay(now ?? Date.now());
		const upcomingTerms: SemesterRef[] = [getDayTerm(today), getUpcomingTerm(today)];

		const createdSemesterIds: Id<"semesters">[] = [];
		for (const { year, term } of upcomingTerms) {
			if (await findSemester(ctx, year, term)) continue;
			createdSemesterIds.push(await insertDraftSemester(ctx, { year, term }));
		}

		const open = await ctx.db
			.query("semesters")
			.withIndex("by_status", (q) => q.eq("status", "open"))
			.collect();
		const finished = open.filter((semester) => getSemesterPeriod(semester).lastDate < today);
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
		requireEditableSemester(semester);

		if (fileId) {
			const file = await ctx.db.system.get(fileId);
			const isWrongType = file?.contentType !== undefined && file.contentType !== "application/pdf";
			if (!file || isWrongType || file.size > MAX_TERMS_FILE_BYTES) {
				throw new ConvexError(
					`Standardvilkårene må være en PDF på høyst ${MAX_TERMS_FILE_BYTES / 1024 / 1024} MB.`,
				);
			}
		}
		await ctx.db.patch(semesterId, { termsFileId: fileId ?? undefined });
		return null;
	},
});
