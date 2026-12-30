import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { MeetingView } from "./meeting-details";

const { details } = vi.hoisted(() => ({ details: { straffepils: [] as object[] } }));
vi.mock("convex/react", () => ({
	useQuery: () => ({
		meeting: { _id: "m1", date: "2027-01-12", time: "17:15", room: "Awk", status: "held" },
		board: [],
		...details,
	}),
	useMutation: () => vi.fn(),
	useAction: () => vi.fn(),
}));
vi.mock("./meeting-header", () => ({ MeetingHeader: () => null }));
vi.mock("./minutes", () => ({ Minutes: () => null }));

const renderMeeting = () => renderToStaticMarkup(<MeetingView meetingId="m1" />);

describe("straffepils on a meeting", () => {
	it("lists who has one, and how many when there are several", () => {
		details.straffepils = [
			{ name: "Kari", count: 1 },
			{ name: "Ola", count: 2 },
		];
		expect(renderMeeting()).toContain("Kari, Ola (2)");
	});

	it("is left out when nobody has one", () => {
		details.straffepils = [];
		expect(renderMeeting()).not.toContain("Straffepils");
	});
});
