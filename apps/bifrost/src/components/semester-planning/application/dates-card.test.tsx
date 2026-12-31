import type { Doc } from "@workspace/backend/convex/dataModel";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DatesCard } from "./dates-card";
import type { ApplicationDetails, SemesterContext } from "./model";

vi.mock("convex/react", () => ({ useMutation: () => vi.fn() }));

const context = {
	semester: { status: "open" },
	dates: [],
	companyByDate: new Map(),
} as unknown as SemesterContext;

type Status = Doc<"companyApplications">["status"];
type Offer = Pick<Doc<"companyApplicationOffers">, "status" | "sentAt" | "requestedDates">;

function listRenderedDates(status: Status, offers: Offer[]) {
	const details = {
		application: { status, availableDates: ["2027-02-09"] },
		offers,
	} as unknown as ApplicationDetails;
	const html = renderToStaticMarkup(
		<DatesCard details={details} context={context} companyName="Solvik AS" />,
	);
	return [...html.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(([, day]) => day);
}

const request: Offer = {
	status: "new_date_requested",
	sentAt: 2,
	requestedDates: ["2027-03-02"],
};

describe("DatesCard", () => {
	it.each<[string, Status, Offer[], string[]]>([
		["the latest offer asks for", "new_date_requested", [request], ["Tir 9. feb", "Tir 2. mars"]],
		[
			"a request without dates",
			"new_date_requested",
			[{ ...request, requestedDates: undefined }],
			["Tir 9. feb"],
		],
		[
			"an older offer asked for",
			"new_date_requested",
			[request, { status: "pending", sentAt: 3 }],
			["Tir 9. feb"],
		],
		["a handled request", "applied", [request], ["Tir 9. feb"]],
	])("shows the ticked dates and those of %s", (_name, status, offers, expected) => {
		expect(listRenderedDates(status, offers)).toEqual(expected);
	});
});
