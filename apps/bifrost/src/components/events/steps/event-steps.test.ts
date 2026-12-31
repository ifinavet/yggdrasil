import { convertOsloDateTime, DAY_MS } from "@workspace/shared/time";
import { describe, expect, it } from "vitest";
import { buildEventSteps, type EventStep, formatStepDate, type StepSource } from "./event-steps";

const START = convertOsloDateTime("2027-01-28", "17:00");
const OPENS = convertOsloDateTime("2027-01-11", "12:00");
const NOW = convertOsloDateTime("2027-01-18", "10:00");
const AFTER = START + 2 * DAY_MS;
const EARLY = OPENS - 30 * DAY_MS;

const SOURCE = {
	event: {
		title: "Teknisk kveld",
		teaser: "Bli med",
		description: "<p>Oppgaver og mat</p>",
		location: "Kaffekroken",
		eventStart: START,
		registrationOpens: OPENS,
		published: true,
		externalEvent: false,
		completedChecklistSteps: [],
	},
	planning: {
		planning: { status: "invited", sentAt: OPENS - 11 * DAY_MS },
		submission: { status: "approved", decidedAt: OPENS - 6 * DAY_MS },
		emails: [],
		awaitingConfirmation: false,
		slackErrors: [],
	},
	reminder: { sendable: true, approvedAt: null, approvedBy: null, delivered: false },
	delivery: {
		status: "scheduled",
		opensAt: START + DAY_MS,
		closesAt: START + 15 * DAY_MS,
		failure: undefined,
	},
	summary: { registered: 31, missingAttendance: 31, report: null },
	now: NOW,
} satisfies StepSource;

type Case = { name: string; changes: Partial<StepSource>; expected: Partial<EventStep> };

const createEvent = (event: Partial<StepSource["event"]>): Pick<StepSource, "event"> => ({
	event: { ...SOURCE.event, ...event },
});
const createPlanning = (
	planning: Partial<NonNullable<StepSource["planning"]>>,
): Pick<StepSource, "planning"> => ({ planning: { ...SOURCE.planning, ...planning } });
const createReminder = (reminder: Partial<StepSource["reminder"]>) => ({
	reminder: { ...SOURCE.reminder, ...reminder },
});
const createDelivery = (delivery: Partial<NonNullable<StepSource["delivery"]>>) => ({
	delivery: { ...SOURCE.delivery, ...delivery },
});
const createSummary = (summary: Partial<StepSource["summary"]>) => ({
	summary: { ...SOURCE.summary, ...summary },
});
const findStep = (id: EventStep["id"], changes: Partial<StepSource>) =>
	buildEventSteps({ ...SOURCE, ...changes }).find((step) => step.id === id);
const listActions = (step?: EventStep) => step?.actions?.map(({ id }) => id) ?? [];
const uninvited = { planning: null, submission: null };

const CASES: Record<EventStep["id"], Case[]> = {
	contact: [
		{ name: "invited", changes: {}, expected: { kind: "done", title: "Bedriften er invitert" } },
		{
			name: "invited to held event",
			changes: { now: AFTER },
			expected: { kind: "done", title: "Bedriften ble invitert" },
		},
		{
			name: "followed up by hand",
			changes: createPlanning({ planning: { status: "manual", resolvedAt: NOW } }),
			expected: { kind: "done", title: "Bedriften er fulgt opp", at: NOW },
		},
		{
			name: "ticked by hand",
			changes: {
				...createPlanning(uninvited),
				...createEvent({ completedChecklistSteps: ["company-contact"] }),
			},
			expected: { kind: "done", title: "Bedriften er kontaktet" },
		},
		{
			name: "early",
			changes: { ...createPlanning(uninvited), now: EARLY },
			expected: { kind: "manual", title: "Inviter bedriften" },
		},
		{
			name: "overdue",
			changes: createPlanning(uninvited),
			expected: { kind: "missing", title: "Inviter bedriften" },
		},
		{
			name: "held without contact",
			changes: { ...createPlanning(uninvited), now: AFTER },
			expected: { kind: "skipped", title: "Kontakt bedriften" },
		},
		{
			name: "external",
			changes: { ...createEvent({ externalEvent: true }), planning: null, now: EARLY },
			expected: { kind: "manual", title: "Kontakt bedriften", actions: [] },
		},
		{
			name: "failures",
			changes: createPlanning({
				emails: [
					{ error: "Adressen finnes ikke", resolvedAt: undefined },
					{ error: "Løst feil", resolvedAt: NOW },
				],
				slackErrors: ["Adressen finnes ikke"],
			}),
			expected: {
				kind: "missing",
				title: "Oppfølging nødvendig",
				notes: [{ kind: "error", text: "Adressen finnes ikke" }],
			},
		},
	],
	answers: [
		{ name: "approved", changes: {}, expected: { kind: "done", title: "Svarene er publisert" } },
		{
			name: "ready",
			changes: createPlanning({ submission: { status: "ready", confirmedAt: NOW } }),
			expected: { kind: "missing", title: "Se over svarene", at: NOW },
		},
		{
			name: "waiting",
			changes: createPlanning({ submission: null }),
			expected: {
				kind: "automatic",
				notes: [{ kind: "automatic", text: "Bedriften har ikke svart ennå" }],
			},
		},
		{
			name: "unconfirmed",
			changes: createPlanning({ submission: null, awaitingConfirmation: true }),
			expected: { notes: [{ kind: "automatic", text: "Bedriften må bekrefte e-posten" }] },
		},
		{
			name: "held without approval",
			changes: { ...createPlanning({ submission: { status: "ready" } }), now: AFTER },
			expected: { kind: "skipped", title: "Svarene ble ikke publisert" },
		},
	],
	registration: [
		{ name: "opened", changes: {}, expected: { kind: "done", title: "Påmeldingen åpnet" } },
		{
			name: "not open",
			changes: { now: EARLY },
			expected: { kind: "automatic", title: "Påmeldingen åpner" },
		},
		{
			name: "text placeholder close to opening",
			changes: createEvent({ teaser: "TBD" }),
			expected: {
				kind: "missing",
				title: "Tekst mangler",
				actions: [{ id: "fill", field: "teaser", label: "Fyll inn teksten" }],
			},
		},
		{
			name: "text placeholder long before opening",
			changes: { ...createEvent({ description: "" }), now: EARLY },
			expected: { kind: "manual", title: "Tekst mangler" },
		},
		{
			name: "unpublished",
			changes: createEvent({ published: false }),
			expected: { kind: "missing", title: "Publiser arrangementet" },
		},
		{
			name: "held unpublished",
			changes: { ...createEvent({ published: false }), now: AFTER },
			expected: { kind: "skipped", title: "Arrangementet ble ikke publisert" },
		},
	],
	location: [
		{ name: "set", changes: {}, expected: { kind: "done", title: "Stedet er satt" } },
		{
			name: "close to deadline",
			changes: createEvent({ location: "TBD" }),
			expected: { kind: "missing", title: "Sted mangler" },
		},
		{
			name: "long before deadline",
			changes: { ...createEvent({ location: "" }), now: EARLY },
			expected: { kind: "manual", title: "Sted mangler" },
		},
		{
			name: "held without location",
			changes: { ...createEvent({ location: "" }), now: AFTER },
			expected: { kind: "skipped", title: "Stedet ble ikke satt" },
		},
	],
	reminder: [
		{ name: "early", changes: {}, expected: { kind: "manual", title: "Send påminnelsen" } },
		{
			name: "due",
			changes: { now: START - 3 * DAY_MS },
			expected: { kind: "missing", title: "Send påminnelsen" },
		},
		{
			name: "unpublished",
			changes: { ...createReminder({ sendable: false }), now: START - 3 * DAY_MS },
			expected: { kind: "manual", actions: [] },
		},
		{
			name: "delivered",
			changes: createReminder({ approvedAt: NOW, approvedBy: "Kari Nordmann", delivered: true }),
			expected: {
				kind: "done",
				at: NOW,
				notes: [{ kind: "automatic", text: "Sendt kl. 10:00 av Kari Nordmann" }],
				actions: [{ id: "reminder", label: "Endre informasjonen" }],
			},
		},
		{
			name: "held without reminder",
			changes: { ...createReminder({ sendable: false }), now: AFTER },
			expected: { kind: "skipped", title: "Påminnelsen ble ikke sendt" },
		},
	],
	preparations: [
		{ name: "open", changes: {}, expected: { kind: "advice" } },
		{
			name: "half ticked",
			changes: createEvent({ completedChecklistSteps: ["food", "practical"] }),
			expected: { kind: "advice" },
		},
		{
			name: "ticked",
			changes: createEvent({ completedChecklistSteps: ["food", "practical", "supplies"] }),
			expected: { kind: "done" },
		},
	],
	attendance: [
		{ name: "upcoming", changes: {}, expected: { kind: "day", notes: [] } },
		{
			name: "missing",
			changes: { ...createSummary({ missingAttendance: 3 }), now: AFTER },
			expected: { kind: "missing", notes: [{ kind: "error", text: "3 mangler oppmøte" }] },
		},
		{
			name: "recorded",
			changes: { ...createSummary({ missingAttendance: 0 }), now: AFTER },
			expected: { kind: "done", title: "Oppmøtet ble registrert" },
		},
		{
			name: "nobody registered",
			changes: { ...createSummary({ registered: 0, missingAttendance: 0 }), now: AFTER },
			expected: { kind: "day" },
		},
		{
			name: "external",
			changes: createEvent({ externalEvent: true }),
			expected: { kind: "day", title: "Arrangementsdagen" },
		},
	],
	form: [
		{
			name: "scheduled",
			changes: {},
			expected: {
				kind: "automatic",
				notes: [
					{ kind: "automatic", text: "Sendes kl. 17:00" },
					{
						kind: "automatic",
						text: "Purringer 1. feb., 5. feb. og 9. feb. til dem som ikke har svart",
					},
				],
			},
		},
		{ name: "open", changes: createDelivery({ status: "open" }), expected: { kind: "done" } },
		{ name: "unplanned", changes: { delivery: null }, expected: { kind: "skipped" } },
		{
			name: "failed",
			changes: createDelivery({ status: "cancelled", failure: "Ingen møtte" }),
			expected: { kind: "missing", notes: [{ kind: "error", text: "Ingen møtte" }] },
		},
	],
	report: [
		{ name: "upcoming", changes: {}, expected: { kind: "manual", title: "Godkjenn rapporten" } },
		{
			name: "building",
			changes: createDelivery({ status: "closed" }),
			expected: { kind: "automatic", title: "Rapporten lages" },
		},
		{
			name: "draft",
			changes: createSummary({ report: { status: "draft" } }),
			expected: { kind: "missing", title: "Godkjenn rapporten" },
		},
		{
			name: "approved",
			changes: createSummary({ report: { status: "approved" } }),
			expected: { kind: "done", title: "Rapporten ble godkjent" },
		},
		{
			name: "without form",
			changes: { delivery: null },
			expected: { kind: "advice", title: "Etterarbeid" },
		},
		{
			name: "without form, ticked",
			changes: {
				delivery: null,
				...createEvent({ completedChecklistSteps: ["expenses", "company-followup"] }),
			},
			expected: { kind: "done", title: "Etterarbeid" },
		},
	],
};

describe.each(Object.entries(CASES))("%s step", (id, cases) => {
	it.each(cases)("$name", ({ changes, expected }) => {
		expect(findStep(id as EventStep["id"], changes)).toMatchObject(expected);
	});
});

describe("event steps", () => {
	it("holds every checklist task once", () => {
		const tasks = buildEventSteps(SOURCE).flatMap((step) => step.tasks ?? []);
		expect(tasks).toHaveLength(14);
		expect(new Set(tasks)).toHaveLength(14);
	});

	it("leaves out what external events lack", () => {
		const steps = buildEventSteps({
			...SOURCE,
			...createEvent({ externalEvent: true }),
			planning: null,
		});
		expect(steps.map(({ id }) => id)).not.toContain("answers");
		expect(steps.map(({ id }) => id)).not.toContain("reminder");
		expect(steps.flatMap(listActions)).toEqual([]);
	});

	it("leaves out preparations once held", () => {
		const steps = buildEventSteps({ ...SOURCE, now: AFTER });
		expect(steps.map(({ id }) => id)).not.toContain("preparations");
	});

	it("sets contact and location deadlines 28 days ahead", () => {
		const at = convertOsloDateTime("2026-12-31", "09:00");
		expect(findStep("location", {})).toMatchObject({ at });
		expect(findStep("contact", createPlanning(uninvited))).toMatchObject({ at });
	});

	it("sorts late openings after location", () => {
		const ids = buildEventSteps({
			...SOURCE,
			...createEvent({ registrationOpens: START - 3 * DAY_MS }),
		}).map(({ id }) => id);
		expect(ids.indexOf("registration")).toBeGreaterThan(ids.indexOf("reminder"));
	});

	it.each([
		{ name: "uninvited", changes: createPlanning(uninvited), actions: ["prepare", "delivery"] },
		{ name: "invited", changes: {}, actions: ["delivery"] },
		{
			name: "held",
			changes: { ...createPlanning(uninvited), now: AFTER },
			actions: ["delivery"],
		},
	])("offers contact actions, $name", ({ changes, actions }) => {
		expect(listActions(findStep("contact", changes))).toEqual(actions);
	});

	it.each([
		{ sendable: true, actions: ["retry", "reminder"] },
		{ sendable: false, actions: ["reminder"] },
	])("offers retry of undelivered reminder, sendable $sendable", ({ sendable, actions }) => {
		const step = findStep("reminder", createReminder({ approvedAt: NOW, sendable }));
		expect(step).toMatchObject({ kind: "missing", title: "Påminnelsen er på vei ut" });
		expect(listActions(step)).toEqual(actions);
	});
});

describe("formatStepDate", () => {
	it.each([
		[NOW, "18. jan. (uke 3), i dag"],
		[NOW + DAY_MS, "19. jan. (uke 3), i morgen"],
		[NOW - DAY_MS, "17. jan. (uke 2), for 1 dag siden"],
		[NOW + 3 * DAY_MS, "21. jan. (uke 3), om 3 dager"],
	])("%s", (at, text) => {
		expect(formatStepDate(at, NOW)).toBe(text);
	});
});
