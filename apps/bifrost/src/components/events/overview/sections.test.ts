import { describe, expect, it } from "vitest";
import {
	buildEventHref,
	describeRegistrations,
	groupByMonth,
	matchesSearch,
	type OverviewEvent,
	splitIntoSections,
} from "./sections";

const NOW = Date.parse("2026-08-24T10:00:00Z");
const PAST_TIME = Date.parse("2026-08-11T15:30:00Z");
const FUTURE_TIME = Date.parse("2026-09-08T14:15:00Z");

function createOverviewEvent(overrides: Partial<OverviewEvent> = {}): OverviewEvent {
	return {
		_id: "event1" as OverviewEvent["_id"],
		slug: "workshop-med-jetbrains",
		title: "Workshop med JetBrains",
		eventStart: FUTURE_TIME,
		registrationOpens: PAST_TIME,
		location: "Escape",
		participationLimit: 50,
		externalEvent: false,
		published: true,
		companyName: "JetBrains",
		companyLogoUrl: null,
		leadName: "Victor Uhnger",
		viewerRole: null,
		registeredCount: 12,
		waitlistCount: 0,
		importedTurnout: null,
		feedbackStatus: null,
		...overrides,
	};
}

describe("splitIntoSections", () => {
	it("shows my upcoming events and my past events with a report to review", () => {
		const upcomingMine = createOverviewEvent({ title: "Kommende", viewerRole: "medhjelper" });
		const pastWithDraft = createOverviewEvent({
			title: "Gjennomført med rapport",
			eventStart: PAST_TIME,
			viewerRole: "hovedansvarlig",
			feedbackStatus: "draft",
		});
		const pastDelivered = createOverviewEvent({
			title: "Gjennomført levert",
			eventStart: PAST_TIME,
			viewerRole: "hovedansvarlig",
			feedbackStatus: "delivered",
		});
		const otherOwnerEvent = createOverviewEvent({ title: "Andres" });
		const unpublishedMine = createOverviewEvent({ published: false, viewerRole: "hovedansvarlig" });

		const { mine } = splitIntoSections(
			[pastWithDraft, pastDelivered, upcomingMine, otherOwnerEvent, unpublishedMine],
			NOW,
		);

		expect(mine).toEqual([pastWithDraft, upcomingMine]);
	});

	it("splits published events into upcoming ascending and past newest first", () => {
		const first = createOverviewEvent({ title: "Først", eventStart: PAST_TIME - 1000 });
		const second = createOverviewEvent({ title: "Andre", eventStart: PAST_TIME });
		const third = createOverviewEvent({ title: "Tredje", eventStart: FUTURE_TIME });
		const hidden = createOverviewEvent({ title: "Skjult", published: false });

		const { upcoming, past, unpublished } = splitIntoSections([first, second, third, hidden], NOW);

		expect(upcoming).toEqual([third]);
		expect(past).toEqual([second, first]);
		expect(unpublished).toEqual([hidden]);
	});

	it("keeps my events while the search filters the other sections", () => {
		const mineUpcoming = createOverviewEvent({
			title: "Workshop med JetBrains",
			viewerRole: "medhjelper",
		});
		const kanbanEvent = createOverviewEvent({ title: "Kodekveld", companyName: "Kantega" });
		const hidden = createOverviewEvent({ title: "Skjult", companyName: "Bekk", published: false });

		const { mine, upcoming, unpublished } = splitIntoSections(
			[mineUpcoming, kanbanEvent, hidden],
			NOW,
			"kantega",
		);

		expect(mine).toEqual([mineUpcoming]);
		expect(upcoming).toEqual([kanbanEvent]);
		expect(unpublished).toEqual([]);
	});
});

describe("matchesSearch", () => {
	it("matches title, company or lead regardless of case, and everything when empty", () => {
		const event = createOverviewEvent({
			title: "Kodekveld",
			companyName: "Kantega",
			leadName: "Victor Uhnger",
		});

		expect(matchesSearch(event, "KODE")).toBe(true);
		expect(matchesSearch(event, " kantega ")).toBe(true);
		expect(matchesSearch(event, "uhnger")).toBe(true);
		expect(matchesSearch(event, "")).toBe(true);
		expect(matchesSearch(event, "bekk")).toBe(false);
	});

	it("ignores a missing lead", () => {
		const event = createOverviewEvent({ leadName: null });

		expect(matchesSearch(event, "uhnger")).toBe(false);
	});
});

describe("groupByMonth", () => {
	it("groups consecutive events by their month in Oslo", () => {
		const lateAugustInOslo = createOverviewEvent({
			eventStart: Date.parse("2026-08-31T22:30:00Z"),
		});
		const september = createOverviewEvent({ eventStart: FUTURE_TIME });
		const august = createOverviewEvent({ eventStart: PAST_TIME });

		const groups = groupByMonth([august, lateAugustInOslo, september]);

		expect(groups.map((group) => [group.label, group.events.length])).toEqual([
			["august", 1],
			["september", 2],
		]);
	});
});

describe("registrations", () => {
	it("describes why an event has no count", () => {
		expect(describeRegistrations(createOverviewEvent({ published: false }), NOW)).toEqual({
			kind: "note",
			text: "Upublisert",
		});
		expect(describeRegistrations(createOverviewEvent({ externalEvent: true }), NOW)).toEqual({
			kind: "note",
			text: "Ekstern påmelding",
		});
		expect(
			describeRegistrations(
				createOverviewEvent({ registrationOpens: Date.parse("2026-08-27T10:00:00Z") }),
				NOW,
			),
		).toEqual({ kind: "note", text: "Åpner 27. aug." });
	});

	it("counts registrations once registration has opened", () => {
		const event = createOverviewEvent({
			registeredCount: 60,
			participationLimit: 60,
			waitlistCount: 8,
		});

		expect(describeRegistrations(event, NOW)).toEqual({
			kind: "count",
			registered: 60,
			limit: 60,
			waitlist: 8,
		});
	});
});

describe("buildEventHref", () => {
	it("uses the id, so events that share a slug open themselves", () => {
		expect(buildEventHref(createOverviewEvent())).toBe("/events/event1");
	});
});

describe("turnout of archived events", () => {
	it.each([
		{ turnout: { registered: 60, attended: 46 }, text: "60 påmeldte, 46 møtte" },
		{ turnout: { attended: 46 }, text: "46 møtte" },
		{ turnout: { registered: 60 }, text: "60 påmeldte" },
		{ turnout: {}, text: "Ukjent" },
	])("reads $text", ({ turnout, text }) => {
		const event = createOverviewEvent({ importedTurnout: turnout, participationLimit: 0 });
		expect(describeRegistrations(event, NOW)).toEqual({ kind: "note", text });
	});
});
