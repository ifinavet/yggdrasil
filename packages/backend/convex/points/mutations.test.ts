import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	DAY_IN_MS,
	givePointsTo,
	HOUR_IN_MS,
	insertEvent,
	insertRegistration,
	insertStudent,
	insertUser,
	listScheduledRecipients,
	pointEmailsAfterDelay,
	pointsFor,
	refusalMessageFrom,
	removedPointsFor,
	setupAdminAndEditor,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { POINT_LIFETIME_MS } from "./lifetime";

const mutations = api.points.mutations;
const manualPoint = { reason: "Manuell prikk", severity: 1 };

beforeEach(() => {
	vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

async function scenario() {
	const { t, companyId, admin, editor } = await setupAdminAndEditor();
	const user = await insertUser(t, "student@example.com");
	const studentId = await insertStudent(t, user._id);
	return { t, companyId, admin, editor, student: asUser(t, user), userId: user._id, studentId };
}

describe("giveManualPoints", () => {
	it("stores the points and emails the student only after the delay", async () => {
		const { t, admin, studentId } = await scenario();

		await admin.mutation(mutations.giveManualPoints, { id: studentId, ...manualPoint });

		expect(await pointsFor(t, studentId)).toMatchObject([manualPoint]);
		vi.advanceTimersByTime(DAY_IN_MS - 1);
		await t.finishInProgressScheduledFunctions();
		expect(await listScheduledRecipients(t, "sendGottenPointsEmail")).toEqual([]);

		expect(await pointEmailsAfterDelay(t)).toEqual(["student@example.com"]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([]);
	});

	it("also sends the lockout email when the points reach the limit", async () => {
		const { t, admin, studentId } = await scenario();
		await givePointsTo(t, studentId, 2);

		await admin.mutation(mutations.giveManualPoints, { id: studentId, ...manualPoint });

		expect(await pointEmailsAfterDelay(t)).toEqual(["student@example.com"]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([
			"student@example.com",
		]);
	});

	it("refuses a student that does not exist", async () => {
		const { t, admin, studentId } = await scenario();
		await t.run((ctx) => ctx.db.delete(studentId));

		const message = await refusalMessageFrom(
			admin.mutation(mutations.giveManualPoints, { id: studentId, ...manualPoint }),
		);

		expect(message).toContain("ikke funnet");
		expect(await pointsFor(t, studentId)).toEqual([]);
	});

	it("refuses a caller without an internal role", async () => {
		const { t, student, studentId } = await scenario();

		const message = await refusalMessageFrom(
			student.mutation(mutations.giveManualPoints, { id: studentId, ...manualPoint }),
		);

		expect(message).toContain("Unauthorized");
		expect(await pointsFor(t, studentId)).toEqual([]);
	});
});

describe("remove", () => {
	it("stops the pending emails when an admin removes the points within the delay", async () => {
		const { t, admin, studentId } = await scenario();
		await admin.mutation(mutations.giveManualPoints, {
			id: studentId,
			...manualPoint,
			severity: 3,
		});

		for (const { _id } of await pointsFor(t, studentId)) {
			await admin.mutation(mutations.remove, { id: _id });
		}

		expect(await pointsFor(t, studentId)).toEqual([]);
		expect(await pointEmailsAfterDelay(t)).toEqual([]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([]);
	});

	it("keeps the row with who removed it, when and why", async () => {
		const { t, admin, studentId } = await scenario();
		const pointId = await givePointsTo(t, studentId, 2);
		const adminUser = await t.run((ctx) =>
			ctx.db
				.query("users")
				.filter((q) => q.eq(q.field("email"), "admin@example.test"))
				.unique(),
		);

		await admin.mutation(mutations.remove, { id: pointId });

		expect(await pointsFor(t, studentId)).toEqual([]);
		expect(await removedPointsFor(t, studentId)).toMatchObject([
			{
				_id: pointId,
				severity: 2,
				removalReason: "removed_by_admin",
				removedBy: adminUser?._id,
				removedAt: expect.any(Number),
			},
		]);
	});

	it("leaves the first removal untouched when the point is removed again", async () => {
		const { t, admin, studentId } = await scenario();
		const pointId = await givePointsTo(t, studentId, 2);
		await admin.mutation(mutations.remove, { id: pointId });
		const [first] = await removedPointsFor(t, studentId);

		vi.advanceTimersByTime(HOUR_IN_MS);
		await admin.mutation(mutations.remove, { id: pointId });

		expect(await removedPointsFor(t, studentId)).toEqual([first]);
	});

	it("refuses a caller who is not an admin", async () => {
		const { t, editor, studentId } = await scenario();
		const pointId = await givePointsTo(t, studentId, 1);

		const message = await refusalMessageFrom(editor.mutation(mutations.remove, { id: pointId }));

		expect(message).toContain("Unauthorized");
		expect(await pointsFor(t, studentId)).toHaveLength(1);
		expect(await removedPointsFor(t, studentId)).toEqual([]);
	});

	it("refuses a student removing their own point", async () => {
		const { t, student, studentId } = await scenario();
		const pointId = await givePointsTo(t, studentId, 1);

		const message = await refusalMessageFrom(student.mutation(mutations.remove, { id: pointId }));

		expect(message).toContain("Unauthorized");
		expect(await removedPointsFor(t, studentId)).toEqual([]);
	});
});

describe("undoing a removal", () => {
	const { undo } = api.deletions.mutations;

	async function removed() {
		const world = await scenario();
		const pointId = await givePointsTo(world.t, world.studentId, 2);
		const receipt = await world.admin.mutation(mutations.remove, { id: pointId });
		if (!receipt) throw new Error("Expected the point to be removed.");
		return { ...world, pointId, deletionId: receipt.deletionId };
	}

	it("brings the point back without a trace of the removal, and lets it be removed again", async () => {
		const { t, admin, studentId, pointId, deletionId } = await removed();

		await admin.mutation(undo, { deletionId });

		const [point] = await pointsFor(t, studentId);
		expect(Object.keys(point ?? {})).not.toContain("removedBy");
		expect(point).toMatchObject({ _id: pointId, severity: 2 });
		expect(await removedPointsFor(t, studentId)).toEqual([]);
		expect(await admin.mutation(mutations.remove, { id: pointId })).not.toBeNull();
		expect(await admin.mutation(mutations.remove, { id: pointId })).toBeNull();
	});

	it("is for admins only", async () => {
		const { t, student, editor, studentId, deletionId } = await removed();
		for (const caller of [student, editor]) {
			expect(await refusalMessageFrom(caller.mutation(undo, { deletionId }))).toContain(
				"Unauthorized",
			);
		}
		expect(await pointsFor(t, studentId)).toEqual([]);
	});

	it("does not bring back a point for attendance that was corrected since", async () => {
		const { t, admin, companyId, userId, studentId } = await scenario();
		const eventId = await insertEvent(t, companyId);
		const id = await insertRegistration(t, eventId, userId, "registered");
		const { updateAttendance } = api.events.registrations.mutations;
		await admin.mutation(updateAttendance, { id, newStatus: "no_show" });
		const [point] = await pointsFor(t, studentId);
		const receipt = await admin.mutation(mutations.remove, { id: point?._id as Id<"points"> });
		if (!receipt) throw new Error("Expected the point to be removed.");
		const { deletionId } = receipt;

		await admin.mutation(updateAttendance, { id, newStatus: "confirmed" });
		expect(await refusalMessageFrom(admin.mutation(undo, { deletionId }))).toBe(
			"Oppmøtet er rettet i mellomtiden, så prikken gjelder ikke lenger.",
		);
		expect(await pointsFor(t, studentId)).toEqual([]);

		await t.run((ctx) => ctx.db.patch(id, { attendanceStatus: "no_show" }));
		await admin.mutation(undo, { deletionId });
		expect(await pointsFor(t, studentId)).toHaveLength(1);
	});

	it("does not give two points for the same registration", async () => {
		const { t, admin, companyId, userId, studentId, pointId, deletionId } = await removed();
		const eventId = await insertEvent(t, companyId);
		const registrationId = await insertRegistration(t, eventId, userId, "registered");
		await t.run(async (ctx) => {
			await ctx.db.patch(pointId, { registrationId });
			await ctx.db.insert("points", { studentId, severity: 1, reason: "Sen", registrationId });
		});

		expect(await refusalMessageFrom(admin.mutation(undo, { deletionId }))).toBe(
			"Studenten har fått en ny prikk for det samme arrangementet.",
		);
	});
});

describe("sendPointEmails", () => {
	it("sends nothing for a point that was removed", async () => {
		const { t, admin, studentId } = await scenario();
		const pointId = await givePointsTo(t, studentId, 3);
		await admin.mutation(mutations.remove, { id: pointId });

		await t.mutation(internal.points.mutations.sendPointEmails, { pointId });

		expect(await listScheduledRecipients(t, "sendGottenPointsEmail")).toEqual([]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([]);
	});

	it("leaves removed points out of the strike limit", async () => {
		const { t, admin, studentId } = await scenario();
		const removedId = await givePointsTo(t, studentId, 3);
		await admin.mutation(mutations.remove, { id: removedId });
		const activeId = await givePointsTo(t, studentId, 1);

		await t.mutation(internal.points.mutations.sendPointEmails, { pointId: activeId });

		expect(await listScheduledRecipients(t, "sendGottenPointsEmail")).toEqual([
			"student@example.com",
		]);
		expect(await listScheduledRecipients(t, "sendTooManyPointsEmail")).toEqual([]);
	});
});

describe("removeExpiredPoints", () => {
	it("keeps removing expired points past one batch", async () => {
		const { t, studentId } = await scenario();
		await t.run(async (ctx) => {
			for (let i = 0; i < 501; i++) {
				await ctx.db.insert("points", { studentId, severity: 1, reason: "Gammel prikk" });
			}
		});
		vi.advanceTimersByTime(POINT_LIFETIME_MS + HOUR_IN_MS);

		await t.mutation(internal.points.mutations.removeExpiredPoints, {});
		await t.finishAllScheduledFunctions(vi.runAllTimers);

		expect(await pointsFor(t, studentId)).toEqual([]);
		expect(await removedPointsFor(t, studentId)).toHaveLength(501);
	});
	it("soft deletes expired points once and leaves fresh ones active", async () => {
		const { t, studentId } = await scenario();
		const expiredId = await givePointsTo(t, studentId, 1);
		vi.advanceTimersByTime(POINT_LIFETIME_MS + HOUR_IN_MS);
		const freshId = await givePointsTo(t, studentId, 1);

		await t.mutation(internal.points.mutations.removeExpiredPoints, {});
		const [removed] = await removedPointsFor(t, studentId);
		vi.advanceTimersByTime(HOUR_IN_MS);
		await t.mutation(internal.points.mutations.removeExpiredPoints, {});

		expect((await pointsFor(t, studentId)).map(({ _id }) => _id)).toEqual([freshId]);
		expect(await removedPointsFor(t, studentId)).toEqual([removed]);
		expect(removed).toMatchObject({
			_id: expiredId,
			removalReason: "expired",
		});
		expect(removed).not.toHaveProperty("removedBy");
	});
});
