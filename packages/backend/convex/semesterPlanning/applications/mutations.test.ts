import { describe, expect, it } from "vitest";
import {
	asUser,
	BILLING_ADDRESS,
	DAY_IN_MS,
	getProductId,
	getRefusalMessage,
	getSeededProductId,
	grantRole,
	insertApplication,
	insertEvent,
	insertInternal,
	insertOrganizer,
	insertRegistration,
	insertSemester,
	insertUser,
	listActivity,
	loadApplication,
	runLive,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { getSourceKey } from "../../invoicing/schedule";

const mutations = api.semesterPlanning.applications.mutations;

async function createPlanningFixture() {
	const { t, companyId } = await setup();
	const editorUser = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editorUser._id, "editor");
	await insertInternal(t, editorUser._id, "Bedriftskontakt");
	const semesterId = await insertSemester(t, { status: "open" });
	await getProductId(t, "regularEvent");
	await t.run(async (ctx) => {
		await ctx.db.insert("semesterDates", {
			semesterId,
			date: "2027-01-19",
			closedLabel: "Kickoff",
		});
		for (const date of ["2027-02-09", "2027-02-11", "2027-02-16"]) {
			await ctx.db.insert("semesterDates", { semesterId, date });
		}
	});
	return { t, companyId, semesterId, editorUser, editor: asUser(t, editorUser) };
}

async function insertOffer(
	t: TestBackend,
	applicationId: Id<"companyApplications">,
	sentBy: Id<"users">,
	status: "pending" | "accepted" = "pending",
) {
	return t.run(async (ctx) =>
		ctx.db.insert("companyApplicationOffers", {
			applicationId,
			date: "2027-02-09",
			productId: await getSeededProductId(ctx, "regularEvent"),
			maxStudents: 40,
			linkToken: `token-${Math.random()}`,
			sentAt: Date.now(),
			sentBy,
			status,
		}),
	);
}

describe("assignDate", () => {
	it("gives the date, logs it, and reports a date the company did not tick", async () => {
		const { t, semesterId, editor, editorUser } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);

		const ticked = await editor.mutation(mutations.assignDate, {
			applicationId,
			date: "2027-02-09",
		});
		expect(ticked).toEqual({ outsideAvailable: false, deletion: null });
		expect((await loadApplication(t, applicationId)).assignedDate).toBe("2027-02-09");

		const unticked = await editor.mutation(mutations.assignDate, {
			applicationId,
			date: "2027-02-11",
		});
		expect(unticked).toEqual({ outsideAvailable: true, deletion: null });

		const history = await listActivity(t, applicationId);
		expect(history.map((row) => [row.type, row.date, row.actorUserId])).toEqual([
			["date_assigned", "2027-02-09", editorUser._id],
			["date_assigned", "2027-02-11", editorUser._id],
		]);
	});

	it("does nothing when the date is unchanged", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, { assignedDate: "2027-02-09" });

		await editor.mutation(mutations.assignDate, { applicationId, date: "2027-02-09" });

		expect(await listActivity(t, applicationId)).toHaveLength(0);
	});

	it("refuses a date another live company holds, and names it", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		await insertApplication(t, semesterId, {
			status: "offer_sent",
			assignedDate: "2027-02-09",
			registry: {
				name: "HAVBRIS AS",
				organizationForm: { code: "AS", description: "Aksjeselskap" },
				fetchedAt: 0,
			},
		});
		const applicationId = await insertApplication(t, semesterId);

		const message = await getRefusalMessage(
			editor.mutation(mutations.assignDate, { applicationId, date: "2027-02-09" }),
		);
		expect(message).toBe("Datoen er allerede gitt til HAVBRIS AS.");
	});

	it("lets two editors race for a date, and only the first wins", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const first = await insertApplication(t, semesterId);
		const second = await insertApplication(t, semesterId);

		const results = await Promise.allSettled([
			editor.mutation(mutations.assignDate, { applicationId: first, date: "2027-02-16" }),
			editor.mutation(mutations.assignDate, { applicationId: second, date: "2027-02-16" }),
		]);

		expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
		const holders = await t.run((ctx) =>
			ctx.db
				.query("companyApplications")
				.withIndex("by_semesterId_and_assignedDate", (q) =>
					q.eq("semesterId", semesterId).eq("assignedDate", "2027-02-16"),
				)
				.collect(),
		);
		expect(holders).toHaveLength(1);
	});

	it("allows a date that only a withdrawn company held", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		await insertApplication(t, semesterId, { status: "withdrawn", assignedDate: "2027-02-09" });
		const applicationId = await insertApplication(t, semesterId);

		await editor.mutation(mutations.assignDate, { applicationId, date: "2027-02-09" });
		expect((await loadApplication(t, applicationId)).assignedDate).toBe("2027-02-09");
	});

	it.each([
		["a closed date", "2027-01-19", "Datoen er stengt: Kickoff."],
		["a date outside the semester", "2027-08-17", "Datoen finnes ikke i semesteret."],
		["an invalid date", "9. februar", "Ugyldig dato."],
	])("refuses %s", async (_case, date, expected) => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);

		expect(
			await getRefusalMessage(editor.mutation(mutations.assignDate, { applicationId, date })),
		).toBe(expected);
	});

	it("moves a confirmed application with an event together with the event, and keeps it confirmed", async () => {
		const { t, companyId, semesterId, editor, editorUser } = await createPlanningFixture();
		const eventId = await insertEvent(t, companyId, {
			published: false,
			eventStart: Date.parse("2027-02-09T15:15:00Z"),
		});
		await insertOrganizer(t, eventId, editorUser._id);
		const applicationId = await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
			eventId,
		});
		const offerId = await insertOffer(t, applicationId, editorUser._id, "accepted");

		await editor.mutation(mutations.assignDate, { applicationId, date: "2027-02-16" });

		const application = await loadApplication(t, applicationId);
		expect([application.status, application.assignedDate, application.eventId]).toEqual([
			"confirmed",
			"2027-02-16",
			eventId,
		]);
		expect((await t.run((ctx) => ctx.db.get(offerId)))?.status).toBe("accepted");
		expect((await t.run((ctx) => ctx.db.get(eventId)))?.eventStart).toBe(
			Date.parse("2027-02-16T15:15:00Z"),
		);
	});

	it("moves a confirmed application without an event back to «Søkt»", async () => {
		const { t, semesterId, editor, editorUser } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
		});
		await insertOffer(t, applicationId, editorUser._id, "accepted");

		await editor.mutation(mutations.assignDate, { applicationId, date: "2027-02-16" });

		const application = await loadApplication(t, applicationId);
		expect([application.status, application.assignedDate]).toEqual(["applied", "2027-02-16"]);
	});

	it("refuses withdrawn applications and closed semesters", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const withdrawn = await insertApplication(t, semesterId, { status: "withdrawn" });
		expect(
			await getRefusalMessage(
				editor.mutation(mutations.assignDate, { applicationId: withdrawn, date: "2027-02-09" }),
			),
		).toBe("Søknaden er arkivert eller avslått.");

		const closedSemesterId = await insertSemester(t, {
			year: 2026,
			term: "autumn",
			status: "closed",
		});
		const old = await insertApplication(t, closedSemesterId);
		expect(
			await getRefusalMessage(
				editor.mutation(mutations.assignDate, { applicationId: old, date: "2027-02-09" }),
			),
		).toBe("Semesteret er stengt.");
	});

	it("moving an application with an open offer cancels the offer and goes back to «Søkt»", async () => {
		const { t, semesterId, editor, editorUser } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, {
			status: "offer_sent",
			assignedDate: "2027-02-09",
		});
		const offerId = await insertOffer(t, applicationId, editorUser._id);

		await editor.mutation(mutations.assignDate, { applicationId, date: "2027-02-16" });

		const application = await loadApplication(t, applicationId);
		expect([application.status, application.assignedDate]).toEqual(["applied", "2027-02-16"]);
		expect((await t.run((ctx) => ctx.db.get(offerId)))?.status).toBe("superseded");
		const history = await listActivity(t, applicationId);
		expect(history.map((row) => [row.type, row.fromStatus, row.toStatus])).toEqual([
			["status_changed", "offer_sent", "applied"],
			["date_assigned", undefined, undefined],
		]);
	});

	it("clearing the date logs the old date and cancels an open offer", async () => {
		const { t, semesterId, editor, editorUser } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, {
			status: "new_date_requested",
			assignedDate: "2027-02-09",
		});
		await insertOffer(t, applicationId, editorUser._id);

		await editor.mutation(mutations.assignDate, { applicationId, date: null });

		const application = await loadApplication(t, applicationId);
		expect([application.status, application.assignedDate]).toEqual(["applied", undefined]);
		const history = await listActivity(t, applicationId);
		expect(history.at(-1)).toMatchObject({ type: "date_cleared", date: "2027-02-09" });
	});

	it("is editor-only", async () => {
		const { t, semesterId } = await createPlanningFixture();
		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");
		const applicationId = await insertApplication(t, semesterId);

		const message = await getRefusalMessage(
			asUser(t, member).mutation(mutations.assignDate, { applicationId, date: "2027-02-09" }),
		);
		expect(message).toContain("Unauthorized");
	});
});

describe("reject, withdraw and reopen", () => {
	it("rejects an application and cancels its offer", async () => {
		const { t, semesterId, editor, editorUser } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, { status: "new_date_requested" });
		const offerId = await insertOffer(t, applicationId, editorUser._id);

		await editor.mutation(mutations.reject, { applicationId, comment: "Ingen ledige datoer." });

		expect((await loadApplication(t, applicationId)).status).toBe("rejected");
		expect((await t.run((ctx) => ctx.db.get(offerId)))?.status).toBe("superseded");
		expect((await listActivity(t, applicationId)).at(-1)?.comment).toBe("Ingen ledige datoer.");
	});

	it("keeps the reason code on the rejected application, and clears it on reopening", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);

		await editor.mutation(mutations.reject, { applicationId, reason: "no_date" });
		expect((await loadApplication(t, applicationId)).rejectionReason).toBe("no_date");

		await editor.mutation(mutations.reopen, { applicationId });
		expect((await loadApplication(t, applicationId)).rejectionReason).toBeUndefined();
	});

	it("rejects without a reason code, and ignores a reason when withdrawing", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const rejectedId = await insertApplication(t, semesterId);
		const withdrawnId = await insertApplication(t, semesterId, { orgNumber: "987654321" });

		await editor.mutation(mutations.reject, { applicationId: rejectedId });
		await editor.mutation(mutations.withdraw, { applicationId: withdrawnId });

		expect((await loadApplication(t, rejectedId)).rejectionReason).toBeUndefined();
		expect((await loadApplication(t, withdrawnId)).rejectionReason).toBeUndefined();
	});

	it("refuses an unknown reason code, and a reason from a member who is not an editor", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);
		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");

		await expect(
			// biome-ignore lint/suspicious/noExplicitAny: an unknown code is the case under test.
			editor.mutation(mutations.reject, { applicationId, reason: "dislike" as any }),
		).rejects.toThrow();
		const message = await getRefusalMessage(
			asUser(t, member).mutation(mutations.reject, { applicationId, reason: "no_date" }),
		);
		expect(message).toContain("Unauthorized");
		const application = await loadApplication(t, applicationId);
		expect([application.status, application.rejectionReason]).toEqual(["applied", undefined]);
	});

	it("refuses to reject a confirmed application", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, { status: "confirmed" });

		expect(await getRefusalMessage(editor.mutation(mutations.reject, { applicationId }))).toBe(
			"Kan ikke gå fra «Bekreftet» til «Avslått av Navet».",
		);
	});

	it("withdrawing deletes an unpublished event, but refuses one that is published or has sign-ups", async () => {
		const { t, companyId, semesterId, editor, editorUser } = await createPlanningFixture();
		const draft = await insertEvent(t, companyId, { published: false });
		const draftApplicationId = await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
			eventId: draft,
		});

		await editor.mutation(mutations.withdraw, { applicationId: draftApplicationId });

		expect(await runLive(t, (ctx) => ctx.db.get(draft))).toBeNull();
		expect((await loadApplication(t, draftApplicationId)).eventId).toBeUndefined();

		const published = await insertEvent(t, companyId);
		const registeredEventId = await insertEvent(t, companyId, { published: false });
		await insertRegistration(t, registeredEventId, editorUser._id, "registered");
		for (const eventId of [published, registeredEventId]) {
			const applicationId = await insertApplication(t, semesterId, {
				status: "confirmed",
				assignedDate: "2027-02-16",
				eventId,
			});
			expect(await getRefusalMessage(editor.mutation(mutations.withdraw, { applicationId }))).toBe(
				"Arrangementet «Testarrangement» er publisert eller har påmeldte. Avpubliser arrangementet og fjern påmeldingene først.",
			);
			expect(await loadApplication(t, applicationId)).toMatchObject({
				status: "confirmed",
				eventId,
			});
		}
	});

	it("withdrawing or clearing the date leaves an unpublished event that has been published behind, and frees the date", async () => {
		const { t, companyId, semesterId, editor } = await createPlanningFixture();
		for (const giveUpDate of [
			(applicationId: Id<"companyApplications">) =>
				editor.mutation(mutations.withdraw, { applicationId }),
			(applicationId: Id<"companyApplications">) =>
				editor.mutation(mutations.assignDate, { applicationId, date: null }),
		]) {
			const eventId = await insertEvent(t, companyId, { published: false });
			await t.run((ctx) =>
				ctx.db.insert("feedbackCampaigns", {
					eventId,
					status: "cancelled",
					opensAt: Date.now(),
					closesAt: Date.now() + DAY_IN_MS,
					generation: 1,
				}),
			);
			const applicationId = await insertApplication(t, semesterId, {
				status: "confirmed",
				assignedDate: "2027-02-09",
				eventId,
			});

			await giveUpDate(applicationId);

			expect(await t.run((ctx) => ctx.db.get(eventId))).toMatchObject({ published: false });
			const application = await loadApplication(t, applicationId);
			expect(application.eventId).toBeUndefined();
			expect(application.status).not.toBe("confirmed");
			const next = await insertApplication(t, semesterId);
			await editor.mutation(mutations.assignDate, { applicationId: next, date: "2027-02-09" });
			expect((await loadApplication(t, next)).assignedDate).toBe("2027-02-09");
			await editor.mutation(mutations.withdraw, { applicationId: next });
		}
	});

	it("withdrawing a confirmed application frees its date for another company", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const confirmed = await insertApplication(t, semesterId, {
			status: "confirmed",
			assignedDate: "2027-02-09",
		});
		const waiting = await insertApplication(t, semesterId);

		await editor.mutation(mutations.withdraw, { applicationId: confirmed });
		await editor.mutation(mutations.assignDate, { applicationId: waiting, date: "2027-02-09" });

		expect((await loadApplication(t, confirmed)).status).toBe("withdrawn");
		expect((await loadApplication(t, confirmed)).assignedDate).toBe("2027-02-09");
		expect((await loadApplication(t, waiting)).assignedDate).toBe("2027-02-09");
	});

	it("reopening clears the old date", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, {
			status: "withdrawn",
			assignedDate: "2027-02-09",
		});

		await editor.mutation(mutations.reopen, { applicationId });

		const application = await loadApplication(t, applicationId);
		expect([application.status, application.assignedDate]).toEqual(["applied", undefined]);
	});

	it("reopening clears a link to an event that is gone", async () => {
		const { t, companyId, semesterId, editor } = await createPlanningFixture();
		const eventId = await insertEvent(t, companyId);
		await t.run((ctx) => ctx.db.delete(eventId));
		const applicationId = await insertApplication(t, semesterId, { status: "declined", eventId });

		await editor.mutation(mutations.reopen, { applicationId });

		expect((await loadApplication(t, applicationId)).eventId).toBeUndefined();
	});

	it("refuses to reopen a live application", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		for (const status of ["applied", "confirmed"] as const) {
			const applicationId = await insertApplication(t, semesterId, { status });

			expect(await getRefusalMessage(editor.mutation(mutations.reopen, { applicationId }))).toBe(
				"Bare avslåtte og trukne søknader kan gjenåpnes.",
			);
		}
	});
});

describe("updatePlanningDetails", () => {
	it("saves the kontaktperson and notes, and clears notes with an empty string", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const member = await insertUser(t, "emil@ifinavet.no");
		await grantRole(t, member._id, "internal");
		const applicationId = await insertApplication(t, semesterId, { internalNotes: "Gammelt" });

		await editor.mutation(mutations.updatePlanningDetails, {
			applicationId,
			responsibleUserId: member._id,
			internalNotes: "Ring før 4. feb",
		});
		expect(await loadApplication(t, applicationId)).toMatchObject({
			responsibleUserId: member._id,
			internalNotes: "Ring før 4. feb",
		});

		await editor.mutation(mutations.updatePlanningDetails, { applicationId, internalNotes: "" });
		expect((await loadApplication(t, applicationId)).internalNotes).toBeUndefined();
		expect(await listActivity(t, applicationId)).toHaveLength(0);
	});

	it("refuses an org-ansvarlig who is not an internal member", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const student = await insertUser(t, "student@uio.no");
		const applicationId = await insertApplication(t, semesterId);

		expect(
			await getRefusalMessage(
				editor.mutation(mutations.updatePlanningDetails, {
					applicationId,
					responsibleUserId: student._id,
				}),
			),
		).toBe("Kontaktpersonen fra Navet må være et internt medlem.");
	});

	it("saves up to two internal medhjelpere, and clears them with an empty list", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const helpers = [];
		for (const email of ["a@ifinavet.no", "b@ifinavet.no", "c@ifinavet.no"]) {
			const user = await insertUser(t, email);
			await grantRole(t, user._id, "internal");
			helpers.push(user._id);
		}
		const [first, second, third] = helpers as [Id<"users">, Id<"users">, Id<"users">];
		const applicationId = await insertApplication(t, semesterId);

		await editor.mutation(mutations.updatePlanningDetails, {
			applicationId,
			helperUserIds: [first, second],
		});
		expect((await loadApplication(t, applicationId)).helperUserIds).toEqual([first, second]);

		expect(
			await getRefusalMessage(
				editor.mutation(mutations.updatePlanningDetails, {
					applicationId,
					helperUserIds: [first, second, third],
				}),
			),
		).toBe("Et arrangement kan ha høyst 2 medhjelpere.");
		expect(
			await getRefusalMessage(
				editor.mutation(mutations.updatePlanningDetails, {
					applicationId,
					helperUserIds: [first, first],
				}),
			),
		).toBe("Samme person er valgt som medhjelper to ganger.");

		await editor.mutation(mutations.updatePlanningDetails, { applicationId, helperUserIds: [] });
		expect((await loadApplication(t, applicationId)).helperUserIds).toBeUndefined();
	});

	it("refuses a medhjelper who is not an internal member", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const student = await insertUser(t, "student@uio.no");
		const applicationId = await insertApplication(t, semesterId);

		expect(
			await getRefusalMessage(
				editor.mutation(mutations.updatePlanningDetails, {
					applicationId,
					helperUserIds: [student._id],
				}),
			),
		).toBe("Medhjelperne må være interne medlemmer.");
	});

	it("changes the team on the event once it exists, and saves notes", async () => {
		const { t, semesterId, editor, companyId } = await createPlanningFixture();
		const member = await insertUser(t, "emil@ifinavet.no");
		await grantRole(t, member._id, "internal");
		const eventId = await t.run((ctx) =>
			ctx.db.insert("events", {
				title: "Fjordkode",
				semesterId,
				teaser: "",
				description: "",
				eventStart: Date.parse("2027-02-09T15:15:00Z"),
				registrationOpens: Date.parse("2027-01-26T11:00:00Z"),
				participationLimit: 40,
				location: "Simula",
				language: "Norsk",
				ageRestriction: "Ingen",
				externalEvent: false,
				hostingCompany: companyId,
				published: false,
			}),
		);
		const applicationId = await insertApplication(t, semesterId, { eventId });

		await editor.mutation(mutations.updatePlanningDetails, {
			applicationId,
			responsibleUserId: member._id,
		});
		expect(
			await t.run((ctx) =>
				ctx.db
					.query("eventOrganizers")
					.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
					.collect(),
			),
		).toMatchObject([{ userId: member._id, role: "hovedansvarlig" }]);
		await editor.mutation(mutations.updatePlanningDetails, { applicationId, internalNotes: "Ok" });
		expect((await loadApplication(t, applicationId)).internalNotes).toBe("Ok");
	});

	it("refuses one person in two team roles", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const member = await insertUser(t, "emil@ifinavet.no");
		await grantRole(t, member._id, "internal");
		const applicationId = await insertApplication(t, semesterId);

		for (const changes of [
			{ responsibleUserId: member._id, orgResponsibleUserId: member._id },
			{ orgResponsibleUserId: member._id, helperUserIds: [member._id] },
		]) {
			expect(
				await getRefusalMessage(
					editor.mutation(mutations.updatePlanningDetails, { applicationId, ...changes }),
				),
			).toBe("Samme person kan ikke ha flere roller i teamet.");
		}
	});

	it("keeps other org-ansvarlige set on the event when the team changes", async () => {
		const { t, semesterId, editor, companyId } = await createPlanningFixture();
		const lead = await insertUser(t, "emil@ifinavet.no");
		const extraOrg = await insertUser(t, "ida@ifinavet.no");
		for (const user of [lead, extraOrg]) await grantRole(t, user._id, "internal");
		const eventId = await insertEvent(t, companyId, { published: false });
		await insertOrganizer(t, eventId, extraOrg._id, "organsvarlig");
		const applicationId = await insertApplication(t, semesterId, { eventId });

		await editor.mutation(mutations.updatePlanningDetails, {
			applicationId,
			responsibleUserId: lead._id,
		});

		const roles = await t.run((ctx) =>
			ctx.db
				.query("eventOrganizers")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.collect(),
		);
		expect(roles.map(({ userId, role }) => ({ userId, role }))).toEqual(
			expect.arrayContaining([
				{ userId: lead._id, role: "hovedansvarlig" },
				{ userId: extraOrg._id, role: "organsvarlig" },
			]),
		);
	});

	it("puts the org-ansvarlig on the event, and saves the room", async () => {
		const { t, semesterId, editor, companyId } = await createPlanningFixture();
		const lead = await insertUser(t, "emil@ifinavet.no");
		const org = await insertUser(t, "ida@ifinavet.no");
		for (const user of [lead, org]) await grantRole(t, user._id, "internal");
		const eventId = await insertEvent(t, companyId, { published: false });
		const applicationId = await insertApplication(t, semesterId, { eventId });

		await editor.mutation(mutations.updatePlanningDetails, {
			applicationId,
			responsibleUserId: lead._id,
			orgResponsibleUserId: org._id,
			room: " Store auditorium ",
		});

		const organizers = await t.run((ctx) =>
			ctx.db
				.query("eventOrganizers")
				.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
				.collect(),
		);
		expect(organizers.map(({ userId, role }) => ({ userId, role }))).toEqual([
			{ userId: lead._id, role: "hovedansvarlig" },
			{ userId: org._id, role: "organsvarlig" },
		]);
		expect(await loadApplication(t, applicationId)).toMatchObject({
			orgResponsibleUserId: org._id,
			room: "Store auditorium",
		});

		await editor.mutation(mutations.updatePlanningDetails, {
			applicationId,
			orgResponsibleUserId: null,
			room: "",
		});
		const cleared = await loadApplication(t, applicationId);
		expect(cleared.orgResponsibleUserId).toBeUndefined();
		expect(cleared.room).toBeUndefined();
	});
});

describe("remove", () => {
	it("removes a deleted application with its offers, history and unsent invoice", async () => {
		const { t, semesterId, editor, editorUser } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, { status: "offer_sent" });
		const offerId = await insertOffer(t, applicationId, editorUser._id);
		await editor.mutation(mutations.withdraw, { applicationId, comment: "Feil bedrift." });
		const invoiceId = await t.run((ctx) =>
			ctx.db.insert("invoices", {
				source: { kind: "companyApplication", applicationId },
				sourceKey: getSourceKey({ kind: "companyApplication", applicationId }),
				serviceAt: 0,
				status: "cancelled",
			}),
		);

		await editor.mutation(mutations.remove, { applicationId });

		expect(await runLive(t, (ctx) => ctx.db.get(applicationId))).toBeNull();
		expect(await runLive(t, (ctx) => ctx.db.get(offerId))).toBeNull();
		expect(await runLive(t, (ctx) => ctx.db.get(invoiceId))).toBeNull();
		expect(await listActivity(t, applicationId)).toEqual([]);
	});

	it("refuses an application that is not deleted", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();

		for (const status of ["applied", "confirmed", "rejected", "declined"] as const) {
			const applicationId = await insertApplication(t, semesterId, { status });
			expect(await getRefusalMessage(editor.mutation(mutations.remove, { applicationId }))).toBe(
				"Bare arkiverte søknader kan fjernes.",
			);
		}
	});

	it("keeps a deleted application that still has an event or was invoiced", async () => {
		const { t, companyId, semesterId, editor } = await createPlanningFixture();
		const eventId = await insertEvent(t, companyId, { published: true });
		const eventApplicationId = await insertApplication(t, semesterId, {
			status: "withdrawn",
			eventId,
		});
		const invoiced = await insertApplication(t, semesterId, { status: "withdrawn" });
		await t.run((ctx) =>
			ctx.db.insert("invoices", {
				source: { kind: "companyApplication", applicationId: invoiced },
				sourceKey: getSourceKey({ kind: "companyApplication", applicationId: invoiced }),
				serviceAt: 0,
				status: "sent",
			}),
		);

		expect(
			await getRefusalMessage(
				editor.mutation(mutations.remove, { applicationId: eventApplicationId }),
			),
		).toBe("Søknaden har fortsatt et arrangement. Slett arrangementet først.");
		expect(
			await getRefusalMessage(editor.mutation(mutations.remove, { applicationId: invoiced })),
		).toBe("Søknaden er fakturert, så den kan ikke fjernes.");
		expect(await t.run((ctx) => ctx.db.get(invoiced))).not.toBeNull();
	});

	it("keeps a deleted application whose invoice was sent and then opened again", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, { status: "withdrawn" });
		await t.run((ctx) =>
			ctx.db.insert("invoices", {
				source: { kind: "companyApplication", applicationId },
				sourceKey: getSourceKey({ kind: "companyApplication", applicationId }),
				serviceAt: 0,
				status: "pending",
				everSentAt: 1,
			}),
		);

		expect(await getRefusalMessage(editor.mutation(mutations.remove, { applicationId }))).toBe(
			"Søknaden er fakturert, så den kan ikke fjernes.",
		);
		expect(await t.run((ctx) => ctx.db.get(applicationId))).not.toBeNull();
	});

	it("requires an editor", async () => {
		const { t, semesterId } = await createPlanningFixture();
		const member = await insertUser(t, "ola@ifinavet.no");
		await grantRole(t, member._id, "internal");
		const applicationId = await insertApplication(t, semesterId, { status: "withdrawn" });

		expect(
			await getRefusalMessage(asUser(t, member).mutation(mutations.remove, { applicationId })),
		).toContain("Unauthorized");
	});
});

describe("updateDetails", () => {
	it("refuses a product that is not an event", async () => {
		const { t, editor, semesterId } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);
		const productId = await t.run(async (ctx) => {
			const products = await ctx.db.query("products").collect();
			return products.find((product) => product.category === "job_listing")?._id;
		});

		expect(
			await getRefusalMessage(
				editor.mutation(mutations.updateDetails, { applicationId, details: { productId } }),
			),
		).toBe("Velg hva slags arrangement dere ønsker.");
	});

	it("saves the changed details, keeps the rest and writes the history", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);
		const productId = await getProductId(t, "largeEvent");

		await editor.mutation(mutations.updateDetails, {
			applicationId,
			details: {
				contact: { name: "Ola Nordmann", email: "ola@fjordkode.no", phone: "+47 987 65 432" },
				productId,
				maxStudents: 120,
				billing: { ...BILLING_ADDRESS, ehfInvoice: true },
			},
		});

		expect(await loadApplication(t, applicationId)).toMatchObject({
			contact: { name: "Ola Nordmann", email: "ola@fjordkode.no", phone: "+47 987 65 432" },
			productId,
			minStudents: 25,
			maxStudents: 120,
			description: "Presentasjon og kodeoppgave.",
			billing: { addressId: expect.any(String), ehfInvoice: true },
		});
		expect(await t.run((ctx) => ctx.db.query("billingAddresses").collect())).toHaveLength(1);
		expect((await listActivity(t, applicationId)).map((entry) => entry.type)).toContain(
			"details_changed",
		);
	});

	it("edits an application without billing", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, { billing: {} });
		await editor.mutation(mutations.updateDetails, { applicationId, details: { maxStudents: 30 } });
		expect(await loadApplication(t, applicationId)).toMatchObject({ maxStudents: 30, billing: {} });
	});

	it("lets Navet set Escape as the venue, which Hugin does not offer", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);

		await editor.mutation(mutations.updateDetails, { applicationId, details: { venue: "escape" } });

		expect((await loadApplication(t, applicationId)).venue).toBe("escape");
	});

	it("clears «Annet fra bedriften» with null", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId, { additionalInfo: "Gammelt" });

		await editor.mutation(mutations.updateDetails, {
			applicationId,
			details: { additionalInfo: null },
		});

		expect((await loadApplication(t, applicationId)).additionalInfo).toBeUndefined();
	});

	it("checks the changed application with the rules from Hugin", async () => {
		const { t, semesterId, editor } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);

		expect(
			await getRefusalMessage(
				editor.mutation(mutations.updateDetails, { applicationId, details: { maxStudents: 80 } }),
			),
		).toContain("har plass til 40");
		expect(
			await getRefusalMessage(
				editor.mutation(mutations.updateDetails, {
					applicationId,
					details: { billing: { ehfInvoice: false } },
				}),
			),
		).toBe("Skriv fakturaadressen.");
		expect((await loadApplication(t, applicationId)).maxStudents).toBe(40);
	});

	it("refuses internal members who are not editors", async () => {
		const { t, semesterId } = await createPlanningFixture();
		const applicationId = await insertApplication(t, semesterId);
		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");

		expect(
			await getRefusalMessage(
				asUser(t, member).mutation(mutations.updateDetails, {
					applicationId,
					details: { description: "Noe annet." },
				}),
			),
		).toContain("Unauthorized");
	});
});
