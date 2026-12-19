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
import { internalMutation, type MutationCtx, mutation } from "../../_generated/server";
import { invoiceFor } from "../../invoicing/schedule";
import { requireSemesterPlanner } from "../access";
import { findActiveApplicationOnDate, requireEditorActor } from "../applicationLifecycle";
import { deleteConfirmations } from "../applications/confirmation";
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

/**
 * Creates a draft semester. Settings (information text, terms link and event start time) are
 * copied from the most recent semester; the dates and the deadline are set afterwards.
 *
 * @param {number} year - The year.
 * @param {"spring" | "autumn"} term - The term.
 *
 * @throws - An error if the caller is not an editor, or the semester already exists.
 * @returns {Id<"semesters">} - The id of the new semester.
 */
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

/**
 * Sets the first and last date of a semester and generates its Tuesdays and Thursdays. Dates that
 * stay in the range keep their closed label; dates that fall out of it are removed, unless a
 * company has been given one.
 *
 * @param {Id<"semesters">} semesterId - The semester to update.
 * @param {string} firstDate - The first day, as YYYY-MM-DD.
 * @param {string} lastDate - The last day, as YYYY-MM-DD.
 *
 * @throws - An error if the caller is not an editor, the range is invalid, the semester is closed,
 * or a removed date is assigned to a company.
 * @returns {null} - Returns null when the dates are updated.
 */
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
		await Promise.all(removed.map((date) => ctx.db.delete(date._id)));
		await Promise.all(
			[...wanted]
				.filter((date) => !kept.has(date))
				.map((date) => ctx.db.insert("semesterDates", { semesterId, date })),
		);
		await ctx.db.patch(semesterId, { firstDate, lastDate });

		return null;
	},
});

/**
 * Updates the application deadline, the texts companies see and when events made from the plan
 * start. An empty string clears a text or the start time.
 *
 * @param {Id<"semesters">} semesterId - The semester to update.
 * @param {string} [applicationDeadline] - The deadline, as YYYY-MM-DD.
 * @param {boolean} [hardDeadline] - Whether Hugin stops taking applications after the deadline.
 * @param {string} [infoText] - Information shown to companies.
 * @param {string} [termsUrl] - Link to the standard terms.
 * @param {string} [defaultEventStartTime] - When events made from the plan start, as HH:mm.
 * @param {string} [confirmEmailSubject] - The subject of the email with the confirm link.
 * @param {string} [confirmEmailText] - Its text, with {bedrift} for the company's name.
 *
 * @throws - An error if the caller is not an editor, a value is invalid, or the semester is closed.
 * @returns {null} - Returns null when the settings are saved.
 */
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

/**
 * Closes a date, with an optional reason (e.g. «Kickoff»), or opens it again with a null label.
 * A date closed without a reason stores an empty label, so closed always means a label is set. A
 * date that is assigned to a company cannot be closed.
 *
 * @param {Id<"semesterDates">} dateId - The date to close or open.
 * @param {string | null} label - Why Navet uses the date (may be empty), or null to open it.
 *
 * @throws - An error if the caller is not an editor, or the date is assigned.
 * @returns {null} - Returns null when the date is updated.
 */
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

/**
 * Moves a semester between draft, open and closed. Opening requires dates and a deadline. Several
 * semesters can be open at once, so companies can choose which one to apply for.
 *
 * @param {Id<"semesters">} semesterId - The semester to update.
 * @param {"draft" | "open" | "closed"} status - The new status.
 *
 * @throws - An error if the caller is not an editor, or the semester is not ready to open.
 * @returns {null} - Returns null when the status is changed.
 */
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
			// The rollover job would close it again the next night.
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

/**
 * Makes sure every confirmed application has its unpublished draft event, and marks the semester
 * plan as finished once no application waits for an offer or an answer. While some still wait, the
 * events are made and the plan stays open. Applications without an event get a proposed Navet team
 * first. Doing it again keeps the first time and person, and only moves drafts whose date changed.
 * An application that needs an offer or answer again reopens the plan.
 *
 * A company without a profile in Bifrost is skipped and named in the result. Any other problem,
 * such as an invalid medhjelper, refuses the whole run with the company's name, so no events are
 * made until it is fixed.
 *
 * @param {Id<"semesters">} semesterId - The semester to finalize.
 *
 * @throws - An error if the caller is not an editor, the semester has no start time for events, or
 * an event cannot be made.
 * @returns {{ created: number, missingProfile: string[], waiting: number }} - How many events were
 * made, the companies skipped for lack of a profile, and how many applications still wait and
 * keep the plan open.
 */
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

/**
 * Marks the semester plan as not finished, so it can be changed and finished again.
 *
 * @param {Id<"semesters">} semesterId - The semester.
 *
 * @throws - An error if the caller is not an editor.
 * @returns {null} - Returns null when the plan is no longer finished.
 */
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

// A semester holds a few hundred applications at most; a bigger one is refused rather than half
// deleted.
const DELETE_LIMIT = 2000;

async function takeAll<T>(rows: { take: (n: number) => Promise<T[]> }): Promise<T[]> {
	const found = await rows.take(DELETE_LIMIT + 1);
	if (found.length > DELETE_LIMIT) {
		throw new ConvexError("Semesteret er for stort til å slettes herfra.");
	}
	return found;
}

/**
 * Deletes a semester and everything that belongs to it: its dates, the events put in its plan by
 * hand (only the link, the events stay), its applications with their offers and history, and the
 * applications still waiting for email confirmation with their links. It refuses an open semester,
 * and a semester whose plan has made events or whose applications are invoiced, since those reach
 * outside the semester and must be removed first.
 *
 * @param {Id<"semesters">} semesterId - The semester to delete.
 *
 * @throws - An error if the caller is not an editor, the semester is open, or it has events made
 * from the plan or invoices.
 * @returns {{ applications: number }} - How many applications were deleted with it.
 */
export const deleteSemester = mutation({
	args: { semesterId: v.id("semesters") },
	returns: v.object({ applications: v.number() }),
	handler: async (ctx, { semesterId }) => {
		await requireSemesterPlanner(ctx);
		const semester = await requireSemester(ctx, semesterId);
		if (semester.status === "open") {
			throw new ConvexError("Steng semesteret for søknader før du sletter det.");
		}

		const applications = await takeAll(
			ctx.db
				.query("companyApplications")
				.withIndex("by_semesterId_and_status", (q) => q.eq("semesterId", semesterId)),
		);
		const [events, invoices] = await Promise.all([
			Promise.all(
				applications.map((application) =>
					application.eventId ? ctx.db.get(application.eventId) : null,
				),
			),
			Promise.all(
				applications.map((application) =>
					invoiceFor(ctx, { kind: "companyApplication", applicationId: application._id }),
				),
			),
		]);
		const withEvent = applications.find((_, index) => events[index]);
		if (withEvent) {
			throw new ConvexError(
				`${withEvent.registry.name} har et arrangement fra planen. Slett arrangementet først.`,
			);
		}
		const invoiced = applications.find((_, index) => invoices[index]);
		if (invoiced) {
			throw new ConvexError(
				`${invoiced.registry.name} er fakturert, så semesteret kan ikke slettes.`,
			);
		}

		const owned = await Promise.all(
			applications.map((application) =>
				Promise.all([
					takeAll(
						ctx.db
							.query("companyApplicationOffers")
							.withIndex("by_applicationId", (q) => q.eq("applicationId", application._id)),
					),
					takeAll(
						ctx.db
							.query("companyApplicationActivity")
							.withIndex("by_applicationId", (q) => q.eq("applicationId", application._id)),
					),
				]),
			),
		);
		await Promise.all(owned.flat(2).map((row) => ctx.db.delete(row._id)));
		await Promise.all(applications.map((application) => ctx.db.delete(application._id)));

		const pending = await takeAll(
			ctx.db
				.query("pendingCompanyApplications")
				.withIndex("by_semesterId", (q) => q.eq("semesterId", semesterId)),
		);
		await Promise.all(pending.map((row) => deleteConfirmations(ctx, row._id)));
		await Promise.all(pending.map((row) => ctx.db.delete(row._id)));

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
		await Promise.all([...dates, ...planEvents].map((row) => ctx.db.delete(row._id)));

		await ctx.db.delete(semesterId);
		return { applications: applications.length };
	},
});

/**
 * Rollover job. Makes sure the running semester and the next one exist as drafts (year and term
 * only, with settings copied from the latest semester), and closes open semesters whose last date
 * has passed. It never sets dates or deadlines and never opens a semester, so running it twice or
 * late is harmless.
 *
 * @param {number} [now] - The current time, for tests. Defaults to Date.now().
 *
 * @returns {{ createdSemesterIds: Id<"semesters">[], closedSemesters: number }} - What changed.
 */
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

/**
 * Where Bifrost uploads a semester's standard terms PDF before saving it with `setTermsFile`.
 *
 * @throws - An error if the caller is not an editor.
 * @returns {string} - A one-time upload address.
 */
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
