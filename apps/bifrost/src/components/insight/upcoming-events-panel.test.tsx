import type { Id } from "@workspace/backend/convex/dataModel";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { UpcomingData } from "./common/engagement-format";
import { EventList } from "./upcoming-events-panel";

vi.mock("next/navigation", () => ({}));
vi.mock("convex/react", () => ({ useMutation: () => vi.fn(), useQuery: () => undefined }));

function createUpcomingEvent(id: string, title: string, registered: number) {
	return {
		_id: id as Id<"events">,
		title,
		companyName: "Brattli Consulting",
		eventStart: Date.UTC(2026, 11, 30, 16),
		registered,
		participationLimit: 60,
		status: { kind: "open" },
	};
}

const SUMMARY = "5 avmeldinger på 12 min på Bedriftspresentasjon, Brattli Consulting";

const data = {
	events: [
		createUpcomingEvent("quiet", "Kodekveld med Brattli Consulting", 12),
		createUpcomingEvent("wave", "Bedriftspresentasjon", 41),
	],
	alerts: [{ _id: "alert", eventId: "wave", rule: "unregisterWave", summary: SUMMARY }],
} as unknown as UpcomingData;

function renderListItems(actions: boolean) {
	const html = renderToStaticMarkup(<EventList data={data} hasActions={actions} />);
	expect(html).not.toContain("<table");
	return html.split("<li").slice(1);
}

describe("EventList", () => {
	it("shows the title, date and seats of every event, naming the company once", () => {
		const [quiet, wave] = renderListItems(true);
		for (const text of ["Kodekveld med Brattli Consulting<", "30. des.", "12 av 60"]) {
			expect(quiet).toContain(text);
		}
		expect(wave).toContain("Bedriftspresentasjon med Brattli Consulting");
		expect(wave).toContain("41 av 60");
	});

	it("puts an alert and its actions on the event it belongs to", () => {
		const [quiet, wave] = renderListItems(true);
		expect(quiet).not.toContain("Avmeldingsbølge");
		expect(quiet).not.toContain("Avvis");
		for (const text of [
			"Avmeldingsbølge",
			"Se avmeldinger",
			"Avvis",
			">5 avmeldinger på 12 min<",
		]) {
			expect(wave).toContain(text);
		}
	});

	it("leaves the actions out of the preview", () => {
		const [, wave] = renderListItems(false);
		expect(wave).toContain("Avmeldingsbølge");
		expect(wave).not.toContain("Avvis");
		expect(wave).not.toContain("5 avmeldinger");
	});
});
