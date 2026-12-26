import { UNDO_WINDOW_MS } from "@workspace/shared/constants";
import { osloDateTimeToEpoch } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	activityFor,
	applicationById,
	asUser,
	endUndoWindow,
	getProductId,
	grantRole,
	insertApplication,
	insertEvent,
	insertInternal,
	insertOrganizer,
	insertSemester,
	insertStudent,
	insertUser,
	refusalMessageFrom,
	runLive,
	setup,
	type TestBackend,
} from "../../test/fixtures";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { getSourceKey } from "../invoicing/schedule";

const { applications, planEvents, semesters } = api.semesterPlanning;
const { undo } = api.deletions.mutations;
const DAY = "2027-02-09";

type InvoiceStatus = Doc<"invoices">["status"];

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(new Date("2027-01-15T12:00:00Z"));
});

afterEach(() => {
	vi.useRealTimers();
});

async function plan(options?: Parameters<typeof setup>[0]) {
	const { t, companyId } = await setup(options);
	const editorUser = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editorUser._id, "internal");
	await insertInternal(t, editorUser._id, "Leder");
	await t.run(async (ctx) => {
		for (const row of await ctx.db.query("internals").collect()) {
			await ctx.db.patch(row._id, { semesterPlanAccess: true });
		}
	});
	const member = await insertUser(t, "ola@ifinavet.no");
	await grantRole(t, member._id, "internal");
	const semesterId = await insertSemester(t, { status: "draft" });
	await t.run((ctx) => ctx.db.insert("semesterDates", { semesterId, date: DAY }));
	return {
		t,
		companyId,
		semesterId,
		editorUser,
		editor: asUser(t, editorUser),
		member: asUser(t, member),
	};
}

function insertInvoice(
	t: TestBackend,
	applicationId: Id<"companyApplications">,
	status: InvoiceStatus,
) {
	const source = { kind: "companyApplication" as const, applicationId };
	return t.run((ctx) =>
		ctx.db.insert("invoices", { source, sourceKey: getSourceKey(source), serviceAt: 0, status }),
	);
}

const invoiceStatus = (t: TestBackend, id: Id<"invoices">) =>
	runLive(t, async (ctx) => (await ctx.db.get(id))?.status ?? null);

describe("undoing the deletion of an application", () => {
	async function archived() {
		const world = await plan();
		const applicationId = await insertApplication(world.t, world.semesterId, {
			status: "withdrawn",
			submissionId: "sendt-en-gang",
		});
		const invoiceId = await insertInvoice(world.t, applicationId, "cancelled");
		await world.t.run((ctx) =>
			ctx.db.insert("companyApplicationActivity", {
				applicationId,
				type: "submitted",
				actor: "company",
			}),
		);
		const { deletionId } = await world.editor.mutation(applications.mutations.remove, {
			applicationId,
		});
		return { ...world, applicationId, invoiceId, deletionId };
	}

	it("hides it from the plan and brings it back with its history and invoice", async () => {
		const { t, semesterId, editor, member, applicationId, invoiceId, deletionId } =
			await archived();
		const listed = () => editor.query(applications.queries.listForSemester, { semesterId });
		expect(await listed()).toEqual([]);
		expect(await invoiceStatus(t, invoiceId)).toBeNull();
		await expect(editor.query(applications.queries.get, { applicationId })).rejects.toThrow();
		expect(await refusalMessageFrom(member.mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);

		await editor.mutation(undo, { deletionId });

		expect(await listed()).toHaveLength(1);
		expect(await activityFor(t, applicationId)).toHaveLength(1);
		expect(await invoiceStatus(t, invoiceId)).toBe("cancelled");
	});

	it("refuses when the company has sent it again, or the semester is gone", async () => {
		const { t, semesterId, editor, deletionId } = await archived();
		const againId = await insertApplication(t, semesterId, { submissionId: "sendt-en-gang" });
		expect(await refusalMessageFrom(editor.mutation(undo, { deletionId }))).toBe(
			"Bedriften har sendt søknaden på nytt i mellomtiden.",
		);

		await t.run((ctx) => ctx.db.delete(againId));
		const semester = await editor.mutation(semesters.mutations.deleteSemester, { semesterId });
		expect(await refusalMessageFrom(editor.mutation(undo, { deletionId }))).toBe(
			"Semesteret ble ikke funnet.",
		);

		await editor.mutation(undo, { deletionId: semester.deletionId });
		await editor.mutation(undo, { deletionId });
	});
});

describe("undoing the removal of an event from the plan", () => {
	async function removed() {
		const world = await plan();
		const eventId = await insertEvent(world.t, world.companyId, {
			eventStart: osloDateTimeToEpoch(DAY, "16:15"),
		});
		const add = () =>
			world.editor.mutation(planEvents.mutations.addEvent, {
				semesterId: world.semesterId,
				eventId,
			});
		const listed = () =>
			world.editor.query(planEvents.queries.listForSemester, { semesterId: world.semesterId });
		await add();
		const [row] = await listed();
		const { deletionId } = await world.editor.mutation(planEvents.mutations.removeEvent, {
			planEventId: row?._id as Id<"semesterPlanEvents">,
		});
		return { ...world, eventId, add, listed, deletionId };
	}

	it("puts it back", async () => {
		const { editor, member, listed, deletionId } = await removed();
		expect(await listed()).toEqual([]);
		expect(await refusalMessageFrom(member.mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);
		await editor.mutation(undo, { deletionId });
		expect(await listed()).toHaveLength(1);
	});

	it("does not put it in twice, or in a closed semester, or after the event is gone", async () => {
		const { t, editor, semesterId, eventId, add, listed, deletionId } = await removed();
		const refusal = () => refusalMessageFrom(editor.mutation(undo, { deletionId }));

		await t.run((ctx) => ctx.db.patch(semesterId, { status: "closed" }));
		expect(await refusal()).toBe("Semesteret er stengt og kan ikke endres.");
		await t.run((ctx) => ctx.db.patch(semesterId, { status: "draft" }));
		await add();
		expect(await refusal()).toBe("Arrangementet er allerede i en semesterplan.");
		expect(await listed()).toHaveLength(1);
		await t.run((ctx) => ctx.db.delete(eventId));
		expect(await refusal()).toBe("Arrangementet ble ikke funnet.");
	});
});

describe("undoing the deletion of a semester", () => {
	async function deleted() {
		const world = await plan();
		const { t, companyId, semesterId, editor, editorUser } = world;
		const eventId = await insertEvent(t, companyId, {
			eventStart: osloDateTimeToEpoch(DAY, "16:15"),
		});
		const studentId = await insertStudent(t, editorUser._id);
		const productId = await getProductId(t, "regularEvent");
		const pendingId = await t.run(async (ctx) => {
			await ctx.db.insert("semesterPlanEvents", { semesterId, eventId, addedBy: editorUser._id });
			await ctx.db.insert("semesterStudentSnapshots", {
				semesterId,
				studentId,
				studyProgram: "Informatikk",
				degree: "Bachelor",
				year: 2,
			});
			const id = await ctx.db.insert("pendingCompanyApplications", {
				semesterId,
				submissionId: "ventende",
				form: {
					orgNumber: "924773189",
					contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+4741234567" },
					productId,
					minStudents: 25,
					maxStudents: 40,
					description: "Presentasjon.",
					availableDates: [DAY],
					venue: "campus",
					wantsToUseEscape: "unsure",
					foodAndDrinks: false,
					foodPurchasedBy: "undecided",
					billing: {},
					targetDegrees: [],
					targetStudyPrograms: [],
					consent: true,
				},
				registry: {
					name: "FJORDKODE AS",
					organizationForm: { code: "AS", description: "Aksjeselskap" },
					fetchedAt: Date.now(),
				},
				submittedAt: Date.now(),
			});
			await ctx.db.insert("companyApplicationConfirmations", {
				pendingId: id,
				tokenHash: "hash",
				expiresAt: Date.now() + UNDO_WINDOW_MS / 2,
			});
			return id;
		});
		const { deletionId } = await editor.mutation(semesters.mutations.deleteSemester, {
			semesterId,
		});
		return { ...world, eventId, pendingId, deletionId };
	}

	const liveRows = (t: TestBackend) =>
		runLive(t, async (ctx) => [
			(await ctx.db.query("semesters").collect()).length,
			(await ctx.db.query("semesterDates").collect()).length,
			(await ctx.db.query("semesterPlanEvents").collect()).length,
			(await ctx.db.query("pendingCompanyApplications").collect()).length,
			(await ctx.db.query("companyApplicationConfirmations").collect()).length,
			(await ctx.db.query("semesterStudentSnapshots").collect()).length,
		]);

	it("brings back everything in it, and the student snapshot stays", async () => {
		const { t, editor, member, deletionId } = await deleted();
		expect(await liveRows(t)).toEqual([0, 0, 0, 0, 0, 1]);
		expect(await editor.query(semesters.queries.list, {})).toEqual([]);
		expect(await refusalMessageFrom(member.mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);

		await editor.mutation(undo, { deletionId });
		await endUndoWindow(t);

		expect(await liveRows(t)).toEqual([1, 1, 1, 1, 1, 1]);
	});

	it("counts the students again when it comes back after the snapshot is cleared", async () => {
		const { t, semesterId, deletionId } = await deleted();
		await t.run((ctx) => ctx.db.patch(semesterId, { studentSnapshotAt: 1 }));
		await endUndoWindow(t);

		await t.mutation(internal.deletions.mutations.restore, { deletionId });

		const semester = await t.run((ctx) => ctx.db.get(semesterId));
		expect(semester).toMatchObject({ status: "draft" });
		expect(semester).not.toHaveProperty("studentSnapshotAt");
	});

	it("keeps the time of a snapshot that is still there", async () => {
		const { t, editor, semesterId, deletionId } = await deleted();
		await t.run((ctx) => ctx.db.patch(semesterId, { studentSnapshotAt: 1 }));

		await editor.mutation(undo, { deletionId });

		expect(await t.run((ctx) => ctx.db.get(semesterId))).toMatchObject({ studentSnapshotAt: 1 });
	});

	it("still erases an unconfirmed application when its link expires, and brings back the rest", async () => {
		const { t, editor, pendingId, deletionId } = await deleted();
		vi.setSystemTime(Date.now() + UNDO_WINDOW_MS / 2 + 100);
		await t.mutation(internal.semesterPlanning.applications.confirmation.purgeExpired, {
			pendingId,
		});
		expect(await t.run((ctx) => ctx.db.get(pendingId))).toBeNull();

		await editor.mutation(undo, { deletionId });

		expect(await liveRows(t)).toEqual([1, 1, 1, 0, 0, 1]);
	});

	it("can be undone at the size that can be deleted, within the limits of a transaction", async () => {
		const { t, companyId, semesterId, editor, editorUser } = await plan({
			transactionLimits: true,
		});
		const eventId = await insertEvent(t, companyId);
		const add = (count: number) =>
			t.run(async (ctx) => {
				for (let i = 0; i < count; i++) {
					await ctx.db.insert("semesterPlanEvents", {
						semesterId,
						eventId,
						addedBy: editorUser._id,
					});
				}
			});
		const remove = () => editor.mutation(semesters.mutations.deleteSemester, { semesterId });

		await add(501);
		expect(await refusalMessageFrom(remove())).toBe(
			"Semesteret er for stort til å slettes herfra.",
		);
		await t.run(async (ctx) => {
			const extra = await ctx.db.query("semesterPlanEvents").first();
			if (extra) await ctx.db.delete(extra._id);
			for (let i = 1; i < 500; i++) {
				await ctx.db.insert("semesterDates", { semesterId, date: `2027-${i}` });
			}
		});
		const { deletionId } = await remove();
		await editor.mutation(undo, { deletionId });

		expect((await liveRows(t)).slice(0, 3)).toEqual([1, 500, 500]);
	}, 20_000);

	it("refuses when the term has a new semester, or its events are in another plan", async () => {
		const { t, editor, eventId, editorUser, deletionId } = await deleted();
		const newId = await editor.mutation(semesters.mutations.create, { year: 2027, term: "spring" });
		expect(await refusalMessageFrom(editor.mutation(undo, { deletionId }))).toBe(
			"Det er opprettet et nytt semester for våren 2027 i mellomtiden.",
		);
		await t.run(async (ctx) => {
			await ctx.db.patch(newId, { term: "autumn" });
			await ctx.db.insert("semesterPlanEvents", {
				semesterId: newId,
				eventId,
				addedBy: editorUser._id,
			});
		});
		expect(await refusalMessageFrom(editor.mutation(undo, { deletionId }))).toBe(
			"Et arrangement fra semesteret er lagt i en annen semesterplan i mellomtiden.",
		);
	});
});

describe("undoing what deleted a draft event", () => {
	async function booked(invoice: InvoiceStatus = "pending") {
		const world = await plan();
		const { t, companyId, semesterId, editorUser } = world;
		const eventId = await insertEvent(t, companyId, {
			published: false,
			eventStart: osloDateTimeToEpoch(DAY, "16:15"),
		});
		await insertOrganizer(t, eventId, editorUser._id);
		const applicationId = await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: DAY,
			eventId,
		});
		const invoiceId = await insertInvoice(t, applicationId, invoice);
		await t.run((ctx) =>
			ctx.db.patch(semesterId, { planFinalizedAt: 1, planFinalizedBy: editorUser._id }),
		);
		const organizers = () =>
			runLive(t, (ctx) =>
				ctx.db
					.query("eventOrganizers")
					.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
					.collect(),
			);
		return { ...world, eventId, applicationId, invoiceId, organizers };
	}

	type World = Awaited<ReturnType<typeof booked>>;

	const clearDate = async ({ editor, applicationId }: World) =>
		(await editor.mutation(applications.mutations.assignDate, { applicationId, date: null }))
			.deletion;
	const withdraw = ({ editor, applicationId }: World) =>
		editor.mutation(applications.mutations.withdraw, { applicationId });

	it.each([
		["clearing the date", clearDate],
		["withdrawing the application", withdraw],
	])("restores the whole booking after %s", async (_name, giveUp) => {
		const world = await booked();
		const { t, semesterId, editor, member, eventId, applicationId, invoiceId, organizers } = world;
		const before = await applicationById(t, applicationId);
		const receipt = await giveUp(world);
		if (!receipt) throw new Error("Expected the draft to be deleted.");
		const { deletionId } = receipt;
		expect(await runLive(t, (ctx) => ctx.db.get(eventId))).toBeNull();
		expect(await organizers()).toEqual([]);
		expect(await invoiceStatus(t, invoiceId)).toBe("cancelled");
		expect(await refusalMessageFrom(member.mutation(undo, { deletionId }))).toContain(
			"Unauthorized",
		);

		await editor.mutation(undo, { deletionId });

		expect(await applicationById(t, applicationId)).toEqual(before);
		expect(await runLive(t, (ctx) => ctx.db.get(eventId))).toMatchObject({ published: false });
		expect(await organizers()).toHaveLength(1);
		expect(await invoiceStatus(t, invoiceId)).toBe("pending");
		expect(await t.run((ctx) => ctx.db.get(semesterId))).toMatchObject({ planFinalizedAt: 1 });
		expect((await activityFor(t, applicationId)).at(-1)).toMatchObject({
			type: "status_changed",
			toStatus: "confirmed",
		});
	});

	it("leaves an invoice alone that was cancelled before", async () => {
		const world = await booked("cancelled");
		const receipt = await withdraw(world);
		await world.editor.mutation(undo, { deletionId: receipt?.deletionId as Id<"deletions"> });
		expect(await invoiceStatus(world.t, world.invoiceId)).toBe("cancelled");
	});

	it("does not mark the plan as finished when another application waits by now", async () => {
		const world = await booked();
		const receipt = await withdraw(world);
		await insertApplication(world.t, world.semesterId, { status: "applied" });
		await world.editor.mutation(undo, { deletionId: receipt?.deletionId as Id<"deletions"> });
		const semester = await world.t.run((ctx) => ctx.db.get(world.semesterId));
		expect(semester?.planFinalizedAt).toBeUndefined();
	});

	it("refuses when the day is given to someone else, or the application has moved on", async () => {
		const world = await booked();
		const { t, semesterId, editor, applicationId } = world;
		const receipt = await clearDate(world);
		const deletionId = receipt?.deletionId as Id<"deletions">;
		const otherId = await insertApplication(t, semesterId, {
			status: "offer_sent",
			assignedDate: DAY,
		});
		expect(await refusalMessageFrom(editor.mutation(undo, { deletionId }))).toBe(
			"Datoen er allerede gitt til FJORDKODE AS.",
		);
		await t.run((ctx) => ctx.db.delete(otherId));
		await editor.mutation(applications.mutations.assignDate, { applicationId, date: DAY });
		expect(await refusalMessageFrom(editor.mutation(undo, { deletionId }))).toBe(
			"Søknaden er endret i mellomtiden, så arrangementet kan ikke gjenopprettes.",
		);
	});

	it("wants the company back before its event", async () => {
		const world = await booked();
		const { t, companyId, editor, editorUser, eventId } = world;
		const receipt = await withdraw(world);
		const deletionId = receipt?.deletionId as Id<"deletions">;
		await t.run(async (ctx) => {
			for (const right of await ctx.db.query("accessRights").collect()) {
				if (right.userId === editorUser._id) await ctx.db.patch(right._id, { role: "admin" });
			}
		});
		const company = await editor.mutation(api.companies.mutations.remove, { id: companyId });

		expect(await refusalMessageFrom(editor.mutation(undo, { deletionId }))).toBe(
			"Bedriften til arrangementet er slettet. Gjenopprett den først.",
		);
		await editor.mutation(undo, { deletionId: company.deletionId });
		await editor.mutation(undo, { deletionId });
		expect(await runLive(t, (ctx) => ctx.db.get(eventId))).not.toBeNull();
	});

	it("has nothing to undo when no event was deleted", async () => {
		const world = await plan();
		const applicationId = await insertApplication(world.t, world.semesterId, { assignedDate: DAY });
		const { deletion } = await world.editor.mutation(applications.mutations.assignDate, {
			applicationId,
			date: null,
		});
		expect(deletion).toBeNull();
		expect(
			await world.editor.mutation(applications.mutations.withdraw, { applicationId }),
		).toBeNull();
	});
});
