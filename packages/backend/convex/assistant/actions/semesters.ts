import { CONFIRM_EMAIL_LIMITS } from "@workspace/shared/semester/confirm-email";
import { formatClosedLabel, formatSemesterName } from "@workspace/shared/semester/labels";
import { toCompanyProfileOrgNumber } from "@workspace/shared/semester/org-number";
import { getDayTerm } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { pick } from "convex-helpers";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { MutationCtx } from "../../functions";
import {
	findCompanyProfile,
	isProfileMissing,
	listApplicationsInSemester,
} from "../../semesterPlanning/applications/helper";
import { findPlanEvent, isEventPlanned } from "../../semesterPlanning/planEvents/helper";
import { isUnsettledApplicationStatus } from "../../semesterPlanning/rules";
import {
	listPendingApplications,
	listSemesterDates,
	listSemesterEvents,
} from "../../semesterPlanning/semesters/helper";
import {
	type Action,
	buildDeletionUndo,
	buildTextInput,
	dateInput,
	defineAction,
	getChange,
	listValues,
	timeInput,
} from "./define";
import {
	canPlanSemesters,
	formatLongDay,
	formatSemester,
	PLAN_PATH,
	requireNamedSemester,
	semesterTarget,
} from "./semesterTargets";
import { eventTarget, findRecentEvent, formatDateTime, getEventPath } from "./targets";

const PERIOD_LABELS = {
	draft: "Utkast",
	open: "Åpent for søknader",
	closed: "Stengt for søknader",
} as const;
const DEADLINE_LABELS = ["Søknader tas imot etter fristen", "Ingen søknader etter fristen"];
const { planEvents, semesters } = api.semesterPlanning;

async function findDate(ctx: MutationCtx, date: string) {
	const semester = await requireNamedSemester(ctx, getDayTerm(date));
	const semesterDate = (await listSemesterDates(ctx, semester._id)).find(
		(row) => row.date === date,
	);
	if (!semesterDate)
		throw new ConvexError("Datoen er ikke en dag for bedriftspresentasjoner i semesteret.");
	return semesterDate;
}

export const create: Action = defineAction({
	description: "Opprett et semester i semesterplanen.",
	input: z.object(semesterTarget),
	isAllowed: canPlanSemesters,
	plan: (ctx, semester) => ({
		title: "Opprett semester",
		changes: [{ label: "Semester", to: formatSemesterName(semester.term, semester.year) }],
		path: PLAN_PATH,
		save: () => ctx.runMutation(semesters.mutations.create, semester),
	}),
});

export const updateSettings: Action = defineAction({
	description:
		"Endre søknadsfrist, starttid for arrangementer eller tekstene bedriftene får i et semester. Ta bare med det som skal endres.",
	input: z.object({
		...semesterTarget,
		applicationDeadline: dateInput.optional().describe("Søknadsfristen som ÅÅÅÅ-MM-DD."),
		isDeadlineHard: z
			.boolean()
			.optional()
			.describe("true når ingen kan søke etter fristen, false når de fortsatt kan."),
		eventStartTime: timeInput.optional().describe("Når arrangementene vanligvis starter, TT:MM."),
		infoText: buildTextInput(5000).optional().describe("Teksten bedriftene leser før de søker."),
		confirmEmailSubject: buildTextInput(CONFIRM_EMAIL_LIMITS.subject).optional(),
		confirmEmailText: buildTextInput(CONFIRM_EMAIL_LIMITS.text)
			.optional()
			.describe("Teksten i e-posten der bedriften bekrefter søknaden. {bedrift} blir navnet."),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { year, term, isDeadlineHard, eventStartTime, ...texts }) => {
		const semester = await requireNamedSemester(ctx, { year, term });
		const { applicationDeadline, infoText, confirmEmailSubject, confirmEmailText } = {
			...pick(semester, [
				"applicationDeadline",
				"infoText",
				"confirmEmailSubject",
				"confirmEmailText",
			]),
			...texts,
		};
		const isHard = semester.hardDeadline === true;
		return {
			title: `Endre innstillingene for ${formatSemester(semester)}`,
			changes: [
				...getChange(
					"Søknadsfrist",
					formatLongDay(semester.applicationDeadline),
					formatLongDay(applicationDeadline),
				),
				...getChange(
					"Etter fristen",
					DEADLINE_LABELS[Number(isHard)],
					DEADLINE_LABELS[Number(isDeadlineHard ?? isHard)],
				),
				...getChange(
					"Starttid",
					semester.defaultEventStartTime,
					eventStartTime ?? semester.defaultEventStartTime,
				),
				...getChange("Tekst til bedriftene", semester.infoText, infoText),
				...getChange("Emne i e-posten", semester.confirmEmailSubject, confirmEmailSubject),
				...getChange("Tekst i e-posten", semester.confirmEmailText, confirmEmailText),
			],
			path: PLAN_PATH,
			save: () =>
				ctx.runMutation(semesters.mutations.updateSettings, {
					semesterId: semester._id,
					hardDeadline: isDeadlineHard,
					defaultEventStartTime: eventStartTime,
					...texts,
				}),
		};
	},
});

export const setStatus: Action = defineAction({
	description:
		"Åpne eller steng et semester for søknader. Når det åpnes, får bedriftene på interesselisten e-post.",
	input: z.object({ ...semesterTarget, status: z.enum(["draft", "open", "closed"]) }),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { status, ...target }) => {
		const semester = await requireNamedSemester(ctx, target);
		const name = formatSemester(semester);
		return {
			title:
				status === "open"
					? `Åpne ${name} og send e-post til bedriftene på interesselisten`
					: `Endre status på ${name}`,
			changes: getChange("Status", PERIOD_LABELS[semester.status], PERIOD_LABELS[status]),
			path: PLAN_PATH,
			save: () =>
				ctx.runMutation(semesters.mutations.setStatus, { semesterId: semester._id, status }),
		};
	},
});

export const setDateClosed: Action = defineAction({
	description:
		"Steng en dato i semesterplanen, for eksempel på en helligdag, eller åpne den igjen.",
	input: z.object({
		date: dateInput,
		isClosed: z.boolean(),
		reason: buildTextInput(100).optional().describe("Hvorfor datoen er stengt."),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { date, isClosed, reason = "" }) => {
		const { _id: dateId, closedLabel } = await findDate(ctx, date);
		const formatState = (label?: string) =>
			label === undefined ? "Ledig" : formatClosedLabel(label);
		return {
			title: `${isClosed ? "Steng" : "Åpne"} ${formatLongDay(date)}`,
			changes: getChange(
				"Dato",
				formatState(closedLabel),
				formatState(isClosed ? reason : undefined),
			),
			path: PLAN_PATH,
			save: () =>
				ctx.runMutation(semesters.mutations.setDateClosed, {
					dateId,
					label: isClosed ? reason : null,
				}),
		};
	},
});

export const finalizePlan: Action = defineAction({
	description:
		"Lag utkast til arrangementer for alle bekreftede søknader i et semester, og marker planen som ferdig når ingen søknader venter.",
	input: z.object(semesterTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const semester = await requireNamedSemester(ctx, target);
		const semesterApplications = await listApplicationsInSemester(ctx, semester._id);
		const waiting = semesterApplications.filter(({ status }) =>
			isUnsettledApplicationStatus(status),
		);
		const confirmedApplications = semesterApplications.filter(
			({ status }) => status === "confirmed",
		);
		const newOrgNumbers = new Set(
			confirmedApplications.flatMap(({ newCompany, eventId, orgNumber }) =>
				newCompany && !eventId ? [toCompanyProfileOrgNumber(orgNumber)] : [],
			),
		);
		const confirmed = await Promise.all(
			confirmedApplications.map(async (application) => ({
				name: application.registry.name,
				hasEvent: application.eventId !== undefined,
				hasProfile: (await findCompanyProfile(ctx, application)) !== null,
				isMissing:
					(application.companyId !== undefined ||
						!newOrgNumbers.has(toCompanyProfileOrgNumber(application.orgNumber))) &&
					(await isProfileMissing(ctx, application)),
			})),
		);
		const listNames = (rows: typeof confirmed) => rows.map(({ name }) => name).join("\n");
		const newEvents = confirmed.filter(({ hasEvent, isMissing }) => !hasEvent && !isMissing);
		return {
			title: `Lag arrangementene for ${formatSemester(semester)}`,
			changes: [
				{ label: "Bekreftede søknader", to: String(confirmed.length) },
				{ label: "Søknader som venter", to: String(waiting.length) },
				...listValues({
					"Nye arrangementer": listNames(newEvents),
					"Får ikke arrangement fordi bedriften mangler i Bifrost": listNames(
						confirmed.filter(({ isMissing }) => isMissing),
					),
					"Nye bedrifter": listNames(newEvents.filter(({ hasProfile }) => !hasProfile)),
					Samtidig:
						newEvents.length > 0
							? "Bifrost fordeler arrangører og planlegger fakturaene"
							: undefined,
				}),
			],
			path: PLAN_PATH,
			save: () => ctx.runMutation(semesters.mutations.finalizePlan, { semesterId: semester._id }),
		};
	},
});

export const reopenPlan: Action = defineAction({
	description: "Fjern markeringen om at semesterplanen er ferdig.",
	input: z.object(semesterTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const semester = await requireNamedSemester(ctx, target);
		return {
			title: `Åpne semesterplanen for ${formatSemester(semester)} igjen`,
			changes:
				semester.planFinalizedAt === undefined
					? []
					: [{ label: "Plan", from: "Ferdig", to: "Under arbeid" }],
			path: PLAN_PATH,
			save: () => ctx.runMutation(semesters.mutations.unfinalizePlan, { semesterId: semester._id }),
		};
	},
});

export const remove: Action = defineAction({
	destructiveLabel: "Slett",
	description: "Slett et semester uten søknader, arrangementer og opptak.",
	input: z.object(semesterTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const semester = await requireNamedSemester(ctx, target);
		const pendingApplications = await listPendingApplications(ctx, semester._id);
		return {
			title: "Slett semester",
			changes: listValues({
				Semester: formatSemesterName(semester.term, semester.year),
				"Søknader som slettes før bedriften har bekreftet dem": pendingApplications
					.filter(({ applicationId }) => !applicationId)
					.map(({ registry }) => registry.name)
					.join(", "),
			}),
			path: PLAN_PATH,
			saveWithUndo: async () =>
				buildDeletionUndo(
					await ctx.runMutation(semesters.mutations.deleteSemester, { semesterId: semester._id }),
				),
		};
	},
});

export const addEvent: Action = defineAction({
	description: "Legg et arrangement inn i semesterplanen.",
	input: z.object(eventTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const event = await findRecentEvent(ctx, target);
		return {
			title: "Legg til i semesterplanen",
			changes: (await isEventPlanned(ctx, event._id))
				? []
				: listValues({ Arrangement: event.title, Tid: formatDateTime(event.eventStart) }),
			path: PLAN_PATH,
			save: () =>
				ctx.runMutation(planEvents.mutations.addEvent, {
					semesterId: event.semesterId,
					eventId: event._id,
				}),
		};
	},
});

export const removeEvent: Action = defineAction({
	destructiveLabel: "Ta ut av planen",
	description: "Ta et arrangement ut av semesterplanen. Selve arrangementet blir ikke slettet.",
	input: z.object(eventTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const event = await findRecentEvent(ctx, target);
		const planEvent = await findPlanEvent(ctx, event._id);
		if (!planEvent) throw new ConvexError("Arrangementet er ikke lagt til for hånd i planen.");
		return {
			title: "Ta ut av semesterplanen",
			changes: listValues({ Arrangement: event.title, Tid: formatDateTime(event.eventStart) }),
			path: getEventPath(event),
			saveWithUndo: async () =>
				buildDeletionUndo(
					await ctx.runMutation(planEvents.mutations.removeEvent, { planEventId: planEvent._id }),
				),
		};
	},
});

export const importEvents: Action = defineAction({
	description: "Legg alle arrangementene i et semester inn i semesterplanen.",
	input: z.object(semesterTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const semester = await requireNamedSemester(ctx, target);
		const events = await listSemesterEvents(ctx, semester._id);
		const newEvents = await Promise.all(
			events.map(async (event) => ((await isEventPlanned(ctx, event._id)) ? [] : [event.title])),
		);
		return {
			title: `Legg arrangementene inn i planen for ${formatSemester(semester)}`,
			changes: listValues({ Arrangementer: newEvents.flat().join("\n") }),
			path: PLAN_PATH,
			save: () =>
				ctx.runMutation(planEvents.mutations.importFromCalendar, { semesterId: semester._id }),
		};
	},
});
