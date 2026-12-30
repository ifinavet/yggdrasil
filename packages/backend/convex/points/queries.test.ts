import { describe, expect, it } from "vitest";
import {
	asUser,
	getRefusalMessage,
	givePoints,
	insertEvent,
	insertRegistration,
	insertStudent,
	insertUser,
	setup,
	setupAdminAndEditor,
} from "../../test/fixtures";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { POINT_LIFETIME_MS } from "./lifetime";

const queries = api.points.queries;

describe("getCurrentStudentsPoints", () => {
	it("returns the caller's points newest first with the time each one expires", async () => {
		const { t } = await setup();
		const student = await insertUser(t, "student@example.com");
		const studentId = await insertStudent(t, student._id);
		const secondUser = await insertUser(t, "annen@example.com");
		const otherId = await insertStudent(t, secondUser._id);
		const olderId = await t.run((ctx) =>
			ctx.db.insert("points", { studentId, reason: "Sen", severity: 1 }),
		);
		const newerId = await t.run((ctx) =>
			ctx.db.insert("points", { studentId, reason: "Ikke møtt", severity: 2 }),
		);
		await t.run((ctx) =>
			ctx.db.insert("points", { studentId: otherId, reason: "Annen", severity: 2 }),
		);
		const [older, newer] = await t.run(async (ctx) => [
			await ctx.db.get(olderId),
			await ctx.db.get(newerId),
		]);

		const points = await asUser(t, student).query(queries.getCurrentStudentsPoints, {});

		expect(points).toEqual([
			{ ...newer, expiresAt: (newer?._creationTime ?? 0) + POINT_LIFETIME_MS },
			{ ...older, expiresAt: (older?._creationTime ?? 0) + POINT_LIFETIME_MS },
		]);
	});

	it("returns null when the caller has no student profile", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "ansatt@example.com");

		expect(await asUser(t, user).query(queries.getCurrentStudentsPoints, {})).toBeNull();
	});

	it("returns null when the signed-in identity has no user record yet", async () => {
		const { t } = await setup();

		const points = await t
			.withIdentity({ subject: "user_not_synced_from_clerk" })
			.query(queries.getCurrentStudentsPoints, {});

		expect(points).toBeNull();
	});
});

describe("getByStudentId", () => {
	it("names the event a point comes from, also after the student left it", async () => {
		const { t, admin, companyId } = await setupAdminAndEditor();
		const student = await insertUser(t, "student@example.com");
		const studentId = await insertStudent(t, student._id);
		const eventId = await insertEvent(t, companyId);
		const keptRegistrationId = await insertRegistration(t, eventId, student._id, "registered");
		const left = await insertRegistration(t, eventId, student._id, "registered");
		await t.run(async (ctx) => {
			for (const registrationId of [keptRegistrationId, left, undefined]) {
				await ctx.db.insert("points", {
					studentId,
					reason: "Ikke møtt",
					severity: 1,
					registrationId,
				});
			}
			await ctx.db.patch(left, { deletedAt: Date.now() });
		});

		const points = await admin.query(queries.getByStudentId, { id: studentId });

		expect(points.map((point) => point.eventId)).toEqual([eventId, eventId, undefined]);
	});

	it("leaves out an event that is deleted", async () => {
		const { t, admin, companyId } = await setupAdminAndEditor();
		const student = await insertUser(t, "student@example.com");
		const studentId = await insertStudent(t, student._id);
		const eventId = await insertEvent(t, companyId);
		const registrationId = await insertRegistration(t, eventId, student._id, "registered");
		await t.run(async (ctx) => {
			await ctx.db.insert("points", { studentId, reason: "Sen", severity: 1, registrationId });
			await ctx.db.patch(eventId, { deletedAt: Date.now() });
		});

		const [point] = await admin.query(queries.getByStudentId, { id: studentId });

		expect(point?.eventId).toBeUndefined();
	});
});

async function removePoint(t: Awaited<ReturnType<typeof setup>>["t"], pointId: Id<"points">) {
	await t.run((ctx) =>
		ctx.db.patch(pointId, { removedAt: Date.now(), removalReason: "removed_by_admin" }),
	);
}

describe("removed points", () => {
	it("are hidden from the student's own list", async () => {
		const { t } = await setup();
		const student = await insertUser(t, "student@example.com");
		const studentId = await insertStudent(t, student._id);
		const removedId = await givePoints(t, studentId, 2);
		const activeId = await givePoints(t, studentId, 1);
		await removePoint(t, removedId);

		const points = await asUser(t, student).query(queries.getCurrentStudentsPoints, {});

		expect(points?.map(({ _id }) => _id)).toEqual([activeId]);
	});

	it("are hidden from the admin list of a student", async () => {
		const { t, admin } = await setupAdminAndEditor();
		const student = await insertUser(t, "student@example.com");
		const studentId = await insertStudent(t, student._id);
		const removedId = await givePoints(t, studentId, 2);
		const activeId = await givePoints(t, studentId, 1);
		await removePoint(t, removedId);

		const points = await admin.query(queries.getByStudentId, { id: studentId });

		expect(points.map(({ _id }) => _id)).toEqual([activeId]);
	});

	it("are left out of the leaderboard totals and drop students with none left", async () => {
		const { t, admin } = await setupAdminAndEditor();
		const retainedStudentId = await insertStudent(t, (await insertUser(t, "a@example.com"))._id);
		const cleared = await insertStudent(t, (await insertUser(t, "b@example.com"))._id);
		await givePoints(t, retainedStudentId, 1);
		await removePoint(t, await givePoints(t, retainedStudentId, 2));
		await removePoint(t, await givePoints(t, cleared, 3));

		const overview = await admin.query(api.users.students.queries.getAllWithPoints, {});

		expect(overview).toMatchObject([{ id: retainedStudentId, points: 1 }]);
	});

	it("refuse a non-admin reading a student's points", async () => {
		const { t, editor } = await setupAdminAndEditor();
		const studentId = await insertStudent(t, (await insertUser(t, "a@example.com"))._id);

		const message = await getRefusalMessage(
			editor.query(queries.getByStudentId, { id: studentId }),
		);

		expect(message).toContain("Unauthorized");
	});
});
