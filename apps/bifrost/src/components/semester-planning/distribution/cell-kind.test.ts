import type { Doc, Id } from "@workspace/backend/convex/dataModel";
import { describe, expect, it } from "vitest";
import { getCellKind } from "./cell-kind";

type Application = Doc<"companyApplications">;

const applicationId = "own" as Id<"companyApplications">;
const rivalId = "other" as Id<"companyApplications">;

function createApplication(overrides: Partial<Application> = {}) {
	return {
		_id: applicationId,
		status: "applied" as const,
		assignedDate: undefined,
		availableDates: ["2027-02-09", "2027-02-11"],
		...overrides,
	};
}

const emptyHolders = new Map<string, { _id: Id<"companyApplications"> }>();

describe("getCellKind", () => {
	it("marks the assigned date, the free ticked dates and leaves the rest empty", () => {
		const app = createApplication({ assignedDate: "2027-02-09" });
		const holders = new Map([["2027-02-09", { _id: applicationId }]]);

		expect(getCellKind({ application: app, date: "2027-02-09", requested: [], holders })).toBe(
			"got",
		);
		expect(getCellKind({ application: app, date: "2027-02-11", requested: [], holders })).toBe(
			"can",
		);
		expect(
			getCellKind({ application: app, date: "2027-02-16", requested: [], holders }),
		).toBeNull();
	});

	it("fades a ticked date another company holds", () => {
		const holders = new Map([["2027-02-11", { _id: rivalId }]]);
		expect(
			getCellKind({ application: createApplication(), date: "2027-02-11", requested: [], holders }),
		).toBe("busy");
	});

	it("marks a free requested date, even one the company did not tick", () => {
		const app = createApplication({ status: "new_date_requested", assignedDate: "2027-02-09" });
		expect(
			getCellKind({
				application: app,
				date: "2027-02-16",
				requested: ["2027-02-16"],
				holders: emptyHolders,
			}),
		).toBe("req");
	});

	it("fades a requested date another company holds, so it does not look clickable", () => {
		const app = createApplication({ status: "new_date_requested", assignedDate: "2027-02-09" });
		const holders = new Map([["2027-02-16", { _id: rivalId }]]);
		expect(
			getCellKind({ application: app, date: "2027-02-16", requested: ["2027-02-16"], holders }),
		).toBe("busy");
	});

	it("shows where a confirmed application can be moved", () => {
		const app = createApplication({ status: "confirmed", assignedDate: "2027-02-09" });
		expect(
			getCellKind({ application: app, date: "2027-02-09", requested: [], holders: emptyHolders }),
		).toBe("got");
		expect(
			getCellKind({ application: app, date: "2027-02-11", requested: [], holders: emptyHolders }),
		).toBe("can");
	});

	it("fades every ticked date of a withdrawn application, its old date too", () => {
		const app = createApplication({ status: "withdrawn", assignedDate: "2027-02-09" });
		expect(
			getCellKind({
				application: app,
				date: "2027-02-09",
				requested: ["2027-02-16"],
				holders: emptyHolders,
			}),
		).toBe("busy");
		expect(
			getCellKind({
				application: app,
				date: "2027-02-16",
				requested: ["2027-02-16"],
				holders: emptyHolders,
			}),
		).toBeNull();
	});
});
