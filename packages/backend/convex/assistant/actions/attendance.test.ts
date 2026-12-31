import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import {
	asUser,
	givePoints,
	insertEvent,
	insertOrganizer,
	insertRegistration,
	insertStudent,
	insertUser,
	runLive,
	setup,
} from "../../../test/fixtures";
import { internal } from "../../_generated/api";
import * as attendance from "./attendance";

const HOUR_MS = 3_600_000;
const event = "Bedpres";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupAttendance({ startOffset = -HOUR_MS } = {}) {
	const { t, companyId } = await setup();
	const intern = await setupMember(t);
	const eventId = await insertEvent(t, companyId, {
		title: event,
		eventStart: Date.now() + startOffset,
	});
	await insertOrganizer(t, eventId, intern._id);
	const insertAttendee = async (firstName: string, lastName: string) => {
		const user = await insertUser(t, `${firstName}.${lastName}@uio.example`.toLowerCase(), {
			firstName,
			lastName,
		});
		const studentId = await insertStudent(t, user._id);
		await insertRegistration(t, eventId, user._id, "registered");
		return studentId;
	};
	const studentId = await insertAttendee("Kari", "Prøvesen");
	const listPoints = () =>
		runLive(t, async (ctx) =>
			(await ctx.db.query("points").collect()).filter(({ removedAt }) => removedAt === undefined),
		);
	const listStatuses = async () =>
		(await runLive(t, (ctx) => ctx.db.query("registrations").collect())).map(
			({ attendanceStatus }) => attendanceStatus,
		);
	return { t, eventId, intern, studentId, insertAttendee, listPoints, listStatuses };
}

describe("setting attendance", () => {
	it("shows the points before they are given, and corrects them", async () => {
		const { intern, listPoints, listStatuses } = await setupAttendance();
		const input = { event, student: "Kari" };
		const { card } = await intern.runAction("attendance.setAttendance", {
			...input,
			status: "no_show",
		});
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "Student", to: "Kari Prøvesen" },
				{ label: "Prikker", from: "0 prikker", to: "2 prikker" },
			]),
		);
		expect(await listStatuses()).toEqual(["no_show"]);
		expect((await listPoints()).map(({ severity }) => severity)).toEqual([2]);

		await intern.runAction("attendance.setAttendance", { ...input, status: "confirmed" });
		expect(await listStatuses()).toEqual(["confirmed"]);
		expect(await listPoints()).toEqual([]);
	});

	it("gives no points before the event has started", async () => {
		const { intern, listPoints } = await setupAttendance({ startOffset: HOUR_MS });
		expect(
			await intern.getProblem("attendance.setAttendance", {
				event,
				student: "Kari",
				status: "late",
			}),
		).toContain("ikke startet");
		expect(await listPoints()).toEqual([]);
	});

	it("is open to every internal, as in Bifrost", async () => {
		const { t, listStatuses } = await setupAttendance();
		const colleague = await setupMember(t, { firstName: "Ola" });
		await colleague.runAction("attendance.setAttendance", {
			event,
			student: "Kari",
			status: "late",
		});
		expect(await listStatuses()).toEqual(["late"]);
	});
});

describe("setting attendance for the rest", () => {
	const complete = { event, status: "no_show" };

	it("records only those who are missing, and never says who they are", async () => {
		const { intern, insertAttendee, listStatuses, listPoints } = await setupAttendance();
		await intern.runAction("attendance.setAttendance", {
			event,
			student: "Kari",
			status: "confirmed",
		});
		await insertAttendee("Per", "Testmann");
		await insertAttendee("Eva", "Testdame");
		const { card } = await intern.runAction("attendance.completeAttendance", complete);
		expect(card?.title).toBe("Registrer oppmøte for 2 studenter på Bedpres");
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "Allerede ført", to: "1 student" },
				{ label: "Prikker", to: "2 prikker til hver av dem" },
			]),
		);
		expect(JSON.stringify(card)).not.toMatch(/Kari|Per |Testmann|Eva|Testdame/);
		expect(await listStatuses()).toEqual(["confirmed", "no_show", "no_show"]);
		expect(await listPoints()).toHaveLength(2);
		expect(await intern.getProblem("attendance.completeAttendance", complete)).toContain(
			"allerede er",
		);
	});

	it("waits until the event has started", async () => {
		const { intern } = await setupAttendance({ startOffset: HOUR_MS });
		expect(await intern.getProblem("attendance.completeAttendance", complete)).toContain(
			"ikke startet",
		);
	});

	it("handles a full auditorium in one confirmation, and refuses more", async () => {
		const { t, companyId } = await setup({ transactionLimits: true });
		const intern = await setupMember(t);
		const eventId = await insertEvent(t, companyId, {
			title: event,
			eventStart: Date.now() - HOUR_MS,
			participationLimit: 200,
		});
		const insertAttendees = async (from: number, to: number) => {
			for (let index = from; index < to; index++) {
				const user = await insertUser(t, `student${index}@uio.example`);
				await insertStudent(t, user._id);
				await insertRegistration(t, eventId, user._id, "registered");
			}
		};
		await insertAttendees(0, 151);
		expect(await intern.getProblem("attendance.completeAttendance", complete)).toContain(
			"for mange",
		);
		const [first] = await runLive(t, (ctx) => ctx.db.query("registrations").collect());
		await t.run(async (ctx) => {
			if (first) await ctx.db.patch(first._id, { attendanceStatus: "confirmed" });
		});
		await intern.runAction("attendance.completeAttendance", complete);
		const statuses = await runLive(t, async (ctx) =>
			(await ctx.db.query("registrations").collect()).map((row) => row.attendanceStatus),
		);
		expect(statuses.filter((status) => status === "no_show")).toHaveLength(150);
	});
});

describe("notices on the card", () => {
	const getNotice = (card?: { changes: { label: string; to: string }[] }) =>
		card?.changes.find(({ label }) => label === "Varsel")?.to;

	it("says when the student can no longer sign up", async () => {
		const { t, intern, studentId } = await setupAttendance();
		await givePoints(t, studentId, 1);
		const { card } = await intern.runAction("attendance.setAttendance", {
			event,
			student: "Kari",
			status: "no_show",
		});
		expect(getNotice(card)).toContain("Med 3 prikker får de også e-post");
	});

	it("says when the student hears that points are removed", async () => {
		const { intern } = await setupAttendance();
		const input = { event, student: "Kari" };
		await intern.runAction("attendance.setAttendance", { ...input, status: "late" });
		const id = await intern.createProposal("attendance.setAttendance", {
			...input,
			status: "confirmed",
		});
		expect(getNotice((await intern.get(id))?.card)).toBeUndefined();
		vi.setSystemTime(Date.now() + 25 * HOUR_MS);
		await intern.confirm(id);
		expect(await intern.get(id)).toMatchObject({ status: "open", isOutdated: true });
		expect(getNotice((await intern.get(id))?.card)).toContain("den gamle prikken er fjernet");
	});

	it("says when the student gets the open feedback form", async () => {
		const { t, eventId, intern } = await setupAttendance();
		await t.run(async (ctx) => {
			const formDefinitionId = await ctx.db.insert("feedbackForms", {
				name: "Standard",
				isDefault: true,
			});
			const formVersionId = await ctx.db.insert("formVersions", {
				formDefinitionId,
				name: "Standard",
				publishedAt: 1,
				createdBy: intern._id,
			});
			await ctx.db.insert("feedbackCampaigns", {
				eventId,
				formVersionId,
				status: "open",
				generation: 1,
				opensAt: Date.now() - HOUR_MS,
				closesAt: Date.now() + 100 * HOUR_MS,
			});
		});
		const id = await intern.createProposal("attendance.setAttendance", {
			event,
			student: "Kari",
			status: "confirmed",
		});
		expect(getNotice((await intern.get(id))?.card)).toBe(
			"Studenten får tilbakemeldingsskjemaet på e-post",
		);
	});

	it("says when the next in line is offered the seat", async () => {
		const { t, eventId, intern } = await setupAttendance({ startOffset: HOUR_MS });
		const waitingStudent = await insertUser(t, "venter@uio.example");
		await insertRegistration(t, eventId, waitingStudent._id, "waitlist");
		const { card } = await intern.runAction("attendance.unregister", { event, student: "Kari" });
		expect(getNotice(card)).toContain("ventelisten");
	});
});

describe("finding a student", () => {
	it("does not take a part of a name for the name", async () => {
		const { intern, insertAttendee } = await setupAttendance();
		await insertAttendee("Hanna", "Eksempel");
		const input = { event, status: "late" };
		expect(
			await intern.getProblem("attendance.setAttendance", { ...input, student: "Ann" }),
		).toContain("Fant ingen student");
		expect(
			await intern.getProblem("attendance.setAttendance", { ...input, student: "Hanna" }),
		).toBeNull();
	});

	it("never names other students to the assistant", async () => {
		const { intern, insertAttendee } = await setupAttendance();
		await insertAttendee("Kari", "Eksempel");
		const getStudentProblem = (student: string) =>
			intern.getProblem("attendance.setAttendance", { event, student, status: "late" });
		for (const student of ["Kari", "Per"]) {
			const problem = await getStudentProblem(student);
			expect(problem).toMatch(/Flere studenter|Fant ingen student/);
			expect(problem).not.toMatch(/Prøvesen|Eksempel/);
		}
		expect(await getStudentProblem("Kari Eksempel")).toBeNull();
	});

	it.each(Object.keys(attendance))(
		"reads nothing about a student in a channel: %s",
		async (name) => {
			const { t, studentId } = await setupAttendance();
			await givePoints(t, studentId, 1);
			await givePoints(t, studentId, 2);
			const admin = await setupMember(t, { role: "admin", firstName: "Ada" });
			const result = await admin.caller.mutation(internal.assistant.proposalDrafts.propose, {
				action: `attendance.${name}`,
				input: { event, student: "Kari Prøvesen", status: "late", count: 1, reason: "Mat" },
				isChannel: true,
			});
			expect(result).toEqual({ problem: expect.stringContaining("direktemelding") });
			expect(JSON.stringify(result)).not.toMatch(/Prøvesen|prikk/);
		},
	);

	it("keeps the student out of what the assistant reads later", async () => {
		const { t } = await setupAttendance();
		const admin = await setupMember(t, { role: "admin", firstName: "Ada" });
		const { proposalId } = await admin.runAction("attendance.givePoints", {
			student: "Kari Prøvesen",
			count: 1,
			reason: "Tok med mat hjem",
		});
		const summary = await admin.caller.mutation(internal.assistant.proposals.closeProposals, {
			proposalIds: [proposalId],
		});
		expect(summary).toContain("Gi 1 prikk");
		expect(summary).not.toMatch(/Prøvesen|uio\.example/);
		expect(await t.run((ctx) => ctx.db.get(proposalId))).not.toBeNull();
	});
});

describe("unregistering", () => {
	it("frees the seat, and can be undone", async () => {
		const { intern, listStatuses } = await setupAttendance({ startOffset: HOUR_MS });
		const { proposalId } = await intern.runAction("attendance.unregister", {
			event,
			student: "Kari",
		});
		expect(await listStatuses()).toEqual([]);
		await intern.undo(proposalId);
		expect(await listStatuses()).toHaveLength(1);
	});
});

describe("unregistering close to the start", () => {
	it("shows the point someone gets for leaving late themselves", async () => {
		const { t, eventId, intern } = await setupAttendance({ startOffset: HOUR_MS });
		await insertStudent(t, intern._id);
		await insertRegistration(t, eventId, intern._id, "registered");
		const { firstName = "", lastName = "" } = (await t.run((ctx) => ctx.db.get(intern._id))) ?? {};
		const getPointsChange = async (student: string) => {
			const id = await intern.createProposal("attendance.unregister", { event, student });
			return (await intern.get(id))?.card.changes.find(({ label }) => label === "Prikker")?.to;
		};
		expect(await getPointsChange(`${firstName} ${lastName}`)).toContain("1 prikk");
		expect(await getPointsChange("Kari Prøvesen")).toBeUndefined();
	});

	it("promises no seat when the event starts before the undo is over", async () => {
		const { t, eventId, intern } = await setupAttendance({ startOffset: 5000 });
		await insertRegistration(
			t,
			eventId,
			(await insertUser(t, "venter@uio.example"))._id,
			"waitlist",
		);
		const id = await intern.createProposal("attendance.unregister", { event, student: "Kari" });
		expect((await intern.get(id))?.card.changes.map(({ label }) => label)).toEqual(["Student"]);
	});
});

describe("points", () => {
	it.each(["super-admin", "admin", "editor"] as const)(
		"are given by a member with the role %s",
		async (role) => {
			const { t, studentId, listPoints } = await setupAttendance();
			const member = await setupMember(t, { role, firstName: "Ada" });
			const reason = "Oppførte seg dårlig";
			await member.runAction("attendance.givePoints", {
				student: "Kari Prøvesen",
				count: 2,
				reason,
			});
			expect(await listPoints()).toMatchObject([{ studentId, severity: 2, reason }]);
		},
	);

	it("are refused from an internal", async () => {
		const { intern, listPoints } = await setupAttendance();
		expect(
			await intern.getProblem("attendance.givePoints", {
				student: "Kari Prøvesen",
				count: 1,
				reason: "Grunn",
			}),
		).toContain("ikke tilgang");
		expect(await listPoints()).toEqual([]);
	});

	it("are refused from someone without a role", async () => {
		const { t, listPoints } = await setupAttendance();
		const student = asUser(t, await insertUser(t, "ola@uio.example"));
		await expect(
			student.mutation(internal.assistant.proposalDrafts.propose, {
				action: "attendance.givePoints",
				input: { student: "Kari Prøvesen", count: 1, reason: "Grunn" },
			}),
		).rejects.toThrow("Unauthorized");
		expect(await listPoints()).toEqual([]);
	});

	it("are removed only by admins", async () => {
		const { t, intern, studentId, listPoints } = await setupAttendance();
		const admin = await setupMember(t, { role: "admin", firstName: "Ada" });
		const editor = await setupMember(t, { role: "editor", firstName: "Eva" });
		const points = { student: "Kari Prøvesen", count: 2, reason: "Oppførte seg dårlig" };
		const { card } = await admin.runAction("attendance.givePoints", points);
		expect(card).toEqual({
			title: "Gi 2 prikker",
			changes: [
				{ label: "Student", to: "Kari Prøvesen" },
				{ label: "Studentens e-post", to: "kari.prøvesen@uio.example" },
				{ label: "Begrunnelse", to: points.reason },
				{ label: "Varsel", to: "Studenten får e-post om prikken etter et døgn" },
			],
			path: `/students/${studentId}`,
		});
		expect(await listPoints()).toMatchObject([{ studentId, severity: 2, reason: points.reason }]);

		const removal = { student: "Kari Prøvesen" };
		for (const member of [intern, editor])
			expect(await member.getProblem("attendance.removePoint", removal)).toContain("ikke tilgang");
		const { proposalId } = await admin.runAction("attendance.removePoint", removal);
		expect(await listPoints()).toEqual([]);
		await admin.undo(proposalId);
		expect(await listPoints()).toHaveLength(1);
	});

	it.each([
		["more than three", { count: 4 }],
		["none", { count: 0 }],
		["no reason", { reason: " " }],
	])("refuses %s", async (_, change) => {
		const { t, listPoints } = await setupAttendance();
		const admin = await setupMember(t, { role: "admin", firstName: "Ada" });
		const input = { student: "Kari Prøvesen", count: 1, reason: "Grunn", ...change };
		expect(await admin.getProblem("attendance.givePoints", input)).not.toContain("ikke tilgang");
		expect(await admin.getProblem("attendance.givePoints", input)).not.toBeNull();
		expect(await listPoints()).toEqual([]);
	});
});
