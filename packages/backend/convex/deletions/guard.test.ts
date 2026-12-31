import { describe, expect, it } from "vitest";
import schema from "../schema";
import { SOFT_DELETED_TABLES } from "./tables";

const sources: Record<string, string> = import.meta.glob(
	["../**/*.ts", "!../**/*.test.ts", "!../_generated/**"],
	{ query: "?raw", import: "default", eager: true },
);

const HARD_DELETES: Record<string, string> = {
	"admissions/lifecycle.ts": "privacy: applications are erased when a period ends",
	"assistant/conversations.ts": "privacy: conversations are erased on request and when they expire",
	"assistant/documents.ts": "derived: copies of files in Google Drive",
	"assistant/files.ts": "privacy: files are erased with their conversation",
	"assistant/progress.ts": "derived: what a running question is doing",
	"assistant/proposals.ts":
		"privacy: proposals are erased with their conversation, and a straffepils that is undone",
	"assistant/reminders.ts":
		"privacy: reminders are erased once sent, on request and with the account of the user",
	"assistant/reports.ts": "privacy: reports are erased with their conversation, and when withdrawn",
	"assistant/slack/threads.ts": "privacy: Slack threads are erased with their conversation",
	"assistant/suggestions.ts":
		"privacy: suggestions are erased with the conversations they build on, and when they expire",
	"boardMeetings/settings.ts": "derived",
	"boardMeetings/straffepils.ts": "privacy: account deletion",
	"deletions/database.ts": "implements purge()",
	"engagement/curves.ts": "derived",
	"engagement/forecastSeed.ts": "local seed",
	"engagement/stats.ts": "derived",
	"events/archive/remove.ts": "the imported archive, which an admin removes as a whole",
	"events/registrations/undo.ts": "the log entry of an unregistration that was undone",
	"events/reminders/mutations.ts": "an emptied text field",
	"events/slack/state.ts": "technical Slack state",
	"feedback/reports/build.ts": "local email captures when a report is anonymized",
	"iam/internal.ts": "derived",
	"iam/localSeed.ts": "local seed",
	"iam/mutations.ts": "derived",
	"jobListingOrders/orders.ts": "privacy: orders with an email address nobody confirmed",
	"mail/drafts.ts": "privacy: drafts are erased with the conversation they were written in",
	"mail/erasure.ts": "privacy: account deletion",
	"pages/favorites.ts": "privacy: account deletion",
	"semesterPlanning/interest/mutations.ts": "privacy: interest list after the email is sent",
	"semesterPlanning/semesters/studentSnapshots.ts": "derived",
	"users/clerk/mutations.ts": "privacy: account deletion",
	"users/guides/mutations.ts": "technical guide state",
};

const PURGES: Record<string, string> = {
	"companies/billingAddresses.ts": "typed addresses no company took over",
	"events/archive/remove.ts": "the imported archive, which an admin removes as a whole",
	"events/helper.ts": "organizers replaced by an edit",
	"events/registrations/mutations.ts": "waitlist rows of deleted users",
	"events/waitlist/mutations.ts": "waitlist cleared by a cron on the event day",
	"iam/localSeed.ts": "local seed",
	"semesterPlanning/applications/confirmation.ts":
		"privacy: applications with an email address nobody confirmed",
	"users/clerk/mutations.ts": "privacy: account deletion",
	"users/organization/former.ts":
		"privacy: former members after two years, and the old row of a member who came back",
};

const DELETED_ROW_WRITES: Record<string, string> = {
	"events/archive/organizers.ts": "the imported organizers, which an admin removes as a whole",
	"events/archive/prices.ts": "the imported prices, which an admin removes as a whole",
};

const OWN_DELETED_AT = ["admissionPeriods", "deletions"];

const RAW_ACCESS = ["functions.ts", "deletions/database.ts"];

function findFiles(pattern: RegExp) {
	return Object.entries(sources)
		.filter(([, source]) => pattern.test(source))
		.map(([path]) => path.replace("../", ""))
		.map((path) => (path.startsWith("./") ? `deletions/${path.slice(2)}` : path));
}

describe("nobody can delete for good by accident", () => {
	it("has no stale entries on the lists of allowed deletes", () => {
		const hard = findFiles(/\bdb\s*\.\s*delete\(/);
		const purging = findFiles(/\bpurge\(/);
		expect(Object.keys(HARD_DELETES).filter((path) => !hard.includes(path))).toEqual([]);
		expect(Object.keys(PURGES).filter((path) => !purging.includes(path))).toEqual([]);
	});

	it("keeps every ctx.db.delete on the list of allowed hard deletes", () => {
		const unlisted = findFiles(/\bdb\s*\.\s*delete\(/).filter((path) => !HARD_DELETES[path]);
		expect(
			unlisted,
			"Use softDelete() from deletions/softDelete.ts so the user can undo it. Privacy and housekeeping go on HARD_DELETES with a reason.",
		).toEqual([]);
	});

	it("keeps every purge() of a guarded table on the list", () => {
		const unlisted = findFiles(/\bpurge\(/).filter(
			(path) => !PURGES[path] && path !== "deletions/database.ts",
		);
		expect(
			unlisted,
			"Use softDelete() from deletions/softDelete.ts so the user can undo it. Privacy and housekeeping go on PURGES with a reason.",
		).toEqual([]);
	});

	it("gets query, mutation and ctx types from functions.ts, where deleted rows are hidden", () => {
		const raw = findFiles(/_generated\/server/).filter((path) => !RAW_ACCESS.includes(path));
		expect(raw, 'Import from "functions" instead of "_generated/server".').toEqual([]);
	});

	it("only writes to deleted rows from the deletions module", () => {
		const outside = findFiles(/\bgetUnfilteredWriter\b/).filter(
			(path) => !path.startsWith("deletions/") && !DELETED_ROW_WRITES[path],
		);
		expect(outside, "Use softDelete(), or a rule in deletions/registry.ts.").toEqual([]);
	});

	it("hides exactly the tables that can be soft deleted", () => {
		const deletableTables = Object.entries(schema.tables)
			.filter(([, table]) => "deletedAt" in ((table.validator as { fields?: object }).fields ?? {}))
			.map(([name]) => name)
			.filter((name) => !OWN_DELETED_AT.includes(name));
		expect(deletableTables.sort()).toEqual([...SOFT_DELETED_TABLES].sort());
	});
});
