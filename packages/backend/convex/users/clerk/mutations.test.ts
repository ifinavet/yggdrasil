import { EVENT_GUIDE_STORAGE_KEY } from "@workspace/shared/events/guide";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
	asUser,
	endUndoWindow,
	getRegistrationStatus,
	givePoints,
	grantRole,
	insertEvent,
	insertInternal,
	insertOrganizer,
	insertRegistration,
	insertSemester,
	insertStudent,
	insertUser,
	setup,
} from "../../../test/fixtures";
import { api, internal } from "../../_generated/api";

const deleteFromClerk = internal.users.clerk.mutations.deleteFromClerk;

async function seedUserWithEveryReference() {
	const { t, companyId } = await setup();
	const user = await insertUser(t, "sletta@example.com");
	const accessRightsId = await grantRole(t, user._id, "admin");
	const studentId = await insertStudent(t, user._id);
	const pointsId = await givePoints(t, studentId, 2);
	const internalId = await insertInternal(t, user._id, "Leder");
	const eventId = await insertEvent(t, companyId, { eventStart: Date.now() - 1 });
	const registrationId = await insertRegistration(t, eventId, user._id, "registered");
	const organizerId = await insertOrganizer(t, eventId, user._id);
	await asUser(t, user).mutation(api.users.guides.mutations.markSeen, {
		guide: EVENT_GUIDE_STORAGE_KEY,
		step: "checklist",
	});
	await t.run((ctx) =>
		ctx.db.insert("resourceFavorites", { userId: user._id, target: "Bedpres", favorite: true }),
	);
	await t.run((ctx) => ctx.db.insert("straffepils", { userId: user._id }));
	const seenGuideStepsId = await t.run(async (ctx) => {
		const [doc] = await ctx.db.query("seenGuideSteps").collect();
		if (!doc) throw new Error("Expected a stored guide step");
		return doc._id;
	});

	return {
		t,
		user,
		accessRightsId,
		studentId,
		pointsId,
		internalId,
		eventId,
		registrationId,
		organizerId,
		seenGuideStepsId,
	};
}

describe("deleting a user from Clerk", () => {
	it("anonymizes the user row instead of removing it", async () => {
		const { t, user } = await seedUserWithEveryReference();

		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });

		const stored = await t.run((ctx) => ctx.db.get(user._id));
		expect(stored).not.toBeNull();
		expect(stored?.email).toBe("");
		expect(`${stored?.firstName} ${stored?.lastName}`).toBe("Slettet bruker");
		expect(stored?.image).toBe("");
		expect(stored?.locked).toBe(true);
		expect(stored?.deleted).toBe(true);
		expect(stored?.externalId).not.toContain(user.externalId);
	});

	it("makes the anonymized user unreachable through the Clerk id", async () => {
		const { t, user } = await seedUserWithEveryReference();

		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });

		const externalUser = await t.run((ctx) =>
			ctx.db
				.query("users")
				.withIndex("by_ExternalId", (q) => q.eq("externalId", user.externalId))
				.first(),
		);
		expect(externalUser).toBeNull();
	});

	it("student snapshots", async () => {
		const { t, user, studentId } = await seedUserWithEveryReference();
		const secondUser = await insertUser(t, "other@example.com");
		const otherId = await insertStudent(t, secondUser._id);
		const spring = await insertSemester(t, { term: "spring" });
		const autumn = await insertSemester(t, { term: "autumn" });
		await t.run(async (ctx) => {
			for (const semesterId of [spring, autumn]) {
				for (const id of [studentId, otherId]) {
					await ctx.db.insert("semesterStudentSnapshots", {
						semesterId,
						studentId: id,
						studyProgram: "Informatikk",
						degree: "Bachelor",
						year: 1,
					});
				}
			}
		});

		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });

		const rows = await t.run((ctx) => ctx.db.query("semesterStudentSnapshots").collect());
		expect(rows.map((row) => row.studentId)).toEqual([otherId, otherId]);
		expect(rows.map((row) => row.semesterId)).toEqual([spring, autumn]);
	});

	it("erases every conversation with the assistant, but nobody else's", async () => {
		const { t, user } = await seedUserWithEveryReference();
		const secondUser = await insertUser(t, "other@example.com");
		await grantRole(t, secondUser._id, "internal");
		const save = internal.assistant.conversations.save;
		const turn = {
			questionId: "q1",
			question: "Hva er FIF?",
			answer: { text: "Et fond.", sources: [] },
		};
		vi.useFakeTimers();
		for (let count = 0; count < 12; count++) await asUser(t, user).mutation(save, turn);
		const { conversationId: keptConversationId } = await asUser(t, secondUser).mutation(save, turn);

		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });
		await t.finishAllScheduledFunctions(vi.runAllTimers);
		vi.useRealTimers();

		const rows = await t.run(async (ctx) => [
			await ctx.db.query("assistantConversations").collect(),
			await ctx.db.query("assistantTurns").collect(),
		]);
		expect(rows).toEqual([
			[expect.objectContaining({ _id: keptConversationId })],
			[expect.objectContaining({ conversationId: keptConversationId })],
		]);
	});

	it("removes the personal records that only exist for that user", async () => {
		const { t, user, accessRightsId, studentId, pointsId, internalId, seenGuideStepsId } =
			await seedUserWithEveryReference();

		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });

		const remaining = await t.run(async (ctx) => ({
			accessRights: await ctx.db.get(accessRightsId),
			student: await ctx.db.get(studentId),
			points: await ctx.db.get(pointsId),
			internal: await ctx.db.get(internalId),
			seenGuideSteps: await ctx.db.get(seenGuideStepsId),
			favorite: await ctx.db.query("resourceFavorites").first(),
			straffepils: await ctx.db.query("straffepils").first(),
		}));
		expect(remaining).toEqual({
			accessRights: null,
			student: null,
			points: null,
			internal: null,
			seenGuideSteps: null,
			favorite: null,
			straffepils: null,
		});
	});

	it("keeps the event history attached to the anonymized user", async () => {
		const { t, user, registrationId, organizerId } = await seedUserWithEveryReference();

		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });

		const history = await t.run(async (ctx) => ({
			registration: await ctx.db.get(registrationId),
			organizer: await ctx.db.get(organizerId),
		}));
		expect(history.registration?.userId).toBe(user._id);
		expect(history.registration?.status).toBe("registered");
		expect(history.organizer?.userId).toBe(user._id);
	});

	it("handles a repeated delete event for the same Clerk id", async () => {
		const { t, user } = await seedUserWithEveryReference();

		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });
		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });

		const users = await t.run((ctx) => ctx.db.query("users").collect());
		expect(users).toHaveLength(1);
		expect(users[0]?.email).toBe("");
		expect(await t.run((ctx) => ctx.db.query("deletedClerkUsers").collect())).toHaveLength(1);
	});

	it("rejects student onboarding after the Clerk account was deleted", async () => {
		const { t, user } = await seedUserWithEveryReference();
		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });
		await expect(
			asUser(t, user).mutation(api.users.students.mutations.createByExternalId, {
				externalId: user.externalId,
				degree: "Bachelor",
				year: 1,
				studyProgram: "Informatikk: programmering og systemarkitektur",
			}),
		).rejects.toThrow("Denne brukeren er slettet.");
		expect(await t.run((ctx) => ctx.db.query("students").collect())).toEqual([]);
	});

	it("clears group leadership and revokes even the sole super-admin", async () => {
		const { t } = await setup();
		const user = await insertUser(t, "admin@example.com");
		const right = await grantRole(t, user._id, "super-admin");
		const group = await t.run((ctx) =>
			ctx.db.insert("internalGroups", {
				name: "Styret",
				description: "",
				leader: user._id,
			}),
		);
		await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });
		expect(await t.run((ctx) => ctx.db.get(right))).toBeNull();
		expect((await t.run((ctx) => ctx.db.get(group)))?.leader).toBeUndefined();
		expect(
			await asUser(t, user).query(api.auth.accessRights.checkRights, {
				right: ["super-admin"],
			}),
		).toBe(false);
	});

	it.each([
		{ role: "attendee", isAttendee: true },
		{ role: "former attendee", isAttendee: true },
		{ role: "imported organizer", isAttendee: true },
		{ role: "former member", isAttendee: false },
	])("written answers about: $role", async ({ role, isAttendee }) => {
		vi.useFakeTimers();
		try {
			const { t, companyId } = await setup();
			const user = await insertUser(t, "sletta@example.com", {
				firstName: "Kristoffer Nord",
				lastName: "Granheim",
			});
			const attendedEventId = await insertEvent(
				t,
				companyId,
				role === "imported organizer"
					? {
							importKey: "2016-09-15:Fjordkode",
							importedOrganizers: [{ userId: user._id, role: "medhjelper" }],
						}
					: {},
			);
			const otherEventIds = await Promise.all(
				Array.from({ length: 6 }, () => insertEvent(t, companyId)),
			);
			if (role === "attendee") await insertRegistration(t, attendedEventId, user._id, "registered");
			if (role === "former attendee")
				await t.run((ctx) =>
					ctx.db.insert("registrationLog", {
						eventId: attendedEventId,
						userId: user._id,
						at: 1,
						change: "unregistered",
						fromStatus: "registered",
					}),
				);
			const answers = {
				fullName: "Takk til Kristoffer Granheim, se www.example.com",
				firstName: "Kristoffer var flink, ring 99 88 77 66",
				other: "Se www.example.com",
			};
			await t.run(async (ctx) => {
				for (const eventId of [attendedEventId, ...otherEventIds]) {
					const campaignId = await ctx.db.insert("feedbackCampaigns", {
						eventId,
						status: "closed",
						opensAt: 0,
						closesAt: 1,
						generation: 1,
					});
					const reportId = await ctx.db.insert("feedbackReports", {
						campaignId,
						eventId,
						eventTitle: "Bedriftspresentasjon",
						eventStart: 1,
						companyName: "Testbedrift",
						recipientEmail: "",
						status: "draft",
						questions: [
							{
								key: "word_of_mouth",
								label: "Hvor hørte du om det?",
								type: "options",
								required: false,
								options: ["Kristoffer"],
								buckets: [{ value: "Kristoffer", label: "Kristoffer", count: 1 }],
								answered: 1,
							},
						],
						totalResponses: 1,
						buildCursor: null,
						revision: 0,
						retentionAt: Date.now() + 1,
					});
					const responseId = await ctx.db.insert("formResponses", {
						campaignId,
						submittedAt: 1,
						data: { ...answers, satisfaction: 5, word_of_mouth: "Kristoffer" },
					});
					for (const [fieldKey, text] of Object.entries(answers))
						await ctx.db.insert("feedbackReportAnswers", {
							reportId,
							responseId,
							fieldKey,
							text,
							visible: true,
						});
				}
			});

			await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });
			await t.finishAllScheduledFunctions(vi.runAllTimers);

			const [responses, reportAnswers] = await t.run((ctx) =>
				Promise.all([
					ctx.db.query("formResponses").collect(),
					ctx.db.query("feedbackReportAnswers").collect(),
				]),
			);
			for (const [index, { data }] of responses.entries()) {
				const isCleaned = isAttendee && index === 0;
				expect(data).toEqual({
					fullName: isCleaned
						? "Takk til [fjernet] [fjernet], se www.example.com"
						: "Takk til [fjernet], se www.example.com",
					firstName: isCleaned ? "[fjernet] var flink, ring 99 88 77 66" : answers.firstName,
					other: answers.other,
					satisfaction: 5,
					word_of_mouth: "Kristoffer",
				});
				expect(reportAnswers.slice(index * 3, index * 3 + 3).map(({ text }) => text)).toEqual([
					data.fullName,
					data.firstName,
					data.other,
				]);
			}
			expect(responses).toHaveLength(7);
		} finally {
			vi.useRealTimers();
		}
	});

	it("scrubs feedback authors across batches while preserving answers and other authors", async () => {
		vi.useFakeTimers();
		try {
			const { t, user } = await seedUserWithEveryReference();
			const formId = "legacy-form";
			await t.run(async (ctx) => {
				for (let i = 0; i < 105; i++) {
					await ctx.db.insert("formResponses", {
						formId,
						userId: user.externalId,
						data: { userId: user.externalId, rating: 5 },
					});
				}
				await ctx.db.insert("formResponses", {
					formId,
					userId: "someone_else",
					data: { userId: "someone_else", rating: 3 },
				});
			});
			await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });
			await t.finishAllScheduledFunctions(vi.runAllTimers);
			const responses = await t.run((ctx) => ctx.db.query("formResponses").collect());
			expect(
				responses.filter((response) => response.data.rating === 5).map((response) => response.data),
			).toEqual(Array.from({ length: 105 }, () => ({ rating: 5 })));
			expect(JSON.stringify(responses)).not.toContain(user.externalId);
			const anonymousResponse = responses.find((response) => response.data.rating === 3);
			expect(
				anonymousResponse && "userId" in anonymousResponse ? anonymousResponse.userId : undefined,
			).toBe("someone_else");
			expect(anonymousResponse?.data).toEqual({ userId: "someone_else", rating: 3 });
			const tombstones = await t.run((ctx) => ctx.db.query("deletedClerkUsers").collect());
			expect(tombstones[0]?.externalIdHash).toMatch(/^[a-f0-9]{64}$/);
			expect(JSON.stringify(tombstones)).not.toContain(user.externalId);
		} finally {
			vi.useRealTimers();
		}
	});
});

describe("reading records that belong to a deleted user", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("skips a deleted user and offers the freed seat to the next live user", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const seated = await insertUser(t, "sitter@example.com");
		const seatedRegistration = await insertRegistration(t, eventId, seated._id, "registered");
		const deleted = await insertUser(t, "sletta@example.com");
		const waitlistedRegistration = await insertRegistration(t, eventId, deleted._id, "waitlist");
		const live = await insertUser(t, "venter@example.com");
		const liveRegistration = await insertRegistration(
			t,
			eventId,
			live._id,
			"waitlist",
			Date.now() + 1,
		);

		await t.mutation(deleteFromClerk, { clerkUserId: deleted.externalId });
		await asUser(t, seated).mutation(api.events.registrations.mutations.unregister, {
			id: seatedRegistration,
		});
		await endUndoWindow(t);

		expect(await getRegistrationStatus(t, waitlistedRegistration)).toBeNull();
		expect(await getRegistrationStatus(t, liveRegistration)).toBe("pending");
		const scheduled = await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());
		expect(
			scheduled.flatMap(({ args }) => (args[0].participantEmail ? [args[0].participantEmail] : [])),
		).toEqual(["venter@example.com"]);
	});

	it("erases an unregistered place with its note, and gives the held seat away", async () => {
		vi.useFakeTimers();
		const { t, companyId } = await setup();
		const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
		const leaving = await insertUser(t, "sletta@example.com");
		const leavingId = await insertRegistration(t, eventId, leaving._id, "registered");
		const waiting = await insertUser(t, "venter@example.com");
		const waitingId = await insertRegistration(t, eventId, waiting._id, "waitlist");
		await asUser(t, leaving).mutation(api.events.registrations.mutations.unregister, {
			id: leavingId,
		});

		await t.mutation(deleteFromClerk, { clerkUserId: leaving.externalId });

		expect(await t.run((ctx) => ctx.db.get(leavingId))).toBeNull();
		expect(await getRegistrationStatus(t, waitingId)).toBe("pending");
		const log = await t.run((ctx) => ctx.db.query("registrationLog").collect());
		expect(log.map(({ change }) => change)).toEqual(["unregistered", "offered"]);
		await endUndoWindow(t);
	});

	it("shows the anonymized name in the registration list", async () => {
		const { t, companyId } = await setup();
		const admin = await insertUser(t, "admin@example.com");
		await grantRole(t, admin._id, "admin");
		const eventId = await insertEvent(t, companyId, { eventStart: Date.now() - 1 });
		const deleted = await insertUser(t, "sletta@example.com");
		await insertRegistration(t, eventId, deleted._id, "registered");

		await t.mutation(deleteFromClerk, { clerkUserId: deleted.externalId });

		const lists = await asUser(t, admin).query(api.events.registrations.queries.getByEventId, {
			eventIdentifier: eventId,
		});
		expect(lists.registered).toHaveLength(1);
		expect(lists.registered[0]?.userName).toBe("Slettet bruker");
	});

	it("returns no board member for a position the deleted user held", async () => {
		const { t } = await setup();
		const deleted = await insertUser(t, "sletta@example.com");
		await insertInternal(t, deleted._id, "Leder");

		await t.mutation(deleteFromClerk, { clerkUserId: deleted.externalId });

		const member = await t.query(api.users.organization.queries.getBoardMemberByPosition, {
			position: "Leder",
		});
		expect(member).toBeNull();
	});

	it("leaves no points behind for the deleted student", async () => {
		const { t } = await setup();
		const admin = await insertUser(t, "admin@example.com");
		await grantRole(t, admin._id, "admin");
		const deleted = await insertUser(t, "sletta@example.com");
		const studentId = await insertStudent(t, deleted._id);
		await givePoints(t, studentId, 2);

		await t.mutation(deleteFromClerk, { clerkUserId: deleted.externalId });

		const overview = await asUser(t, admin).query(api.users.students.queries.getAllWithPoints, {});
		expect(overview).toEqual([]);
	});

	it.each(["registered", "pending", "waitlist"] as const)(
		"removes a future %s registration and fills available seats",
		async (status) => {
			const { t, companyId } = await setup();
			const eventId = await insertEvent(t, companyId, { participationLimit: 1 });
			const deleted = await insertUser(t, "sletta@example.com");
			const registration = await insertRegistration(t, eventId, deleted._id, status);
			const live = await insertUser(t, "venter@example.com");
			const waiting = await insertRegistration(t, eventId, live._id, "waitlist", Date.now() + 1);
			await t.mutation(deleteFromClerk, { clerkUserId: deleted.externalId });
			expect(await getRegistrationStatus(t, registration)).toBeNull();
			expect(await getRegistrationStatus(t, waiting)).toBe("pending");
			const log = await t.run((ctx) =>
				ctx.db
					.query("registrationLog")
					.withIndex("by_userId_and_at", (q) => q.eq("userId", deleted._id))
					.collect(),
			);
			expect(log.map(({ change, fromStatus }) => ({ change, fromStatus }))).toEqual([
				{ change: "unregistered", fromStatus: status },
			]);
		},
	);

	it.each(["confirmed", "late", "no_show"] as const)(
		"allows retained attendance to be marked %s without points or email",
		async (newStatus) => {
			const { t, user, registrationId } = await seedUserWithEveryReference();
			const admin = await insertUser(t, "admin@example.com");
			await grantRole(t, admin._id, "admin");
			await t.run((ctx) => ctx.db.patch(registrationId, { note: "Personal dietary details" }));
			await t.mutation(deleteFromClerk, { clerkUserId: user.externalId });
			await asUser(t, admin).mutation(api.events.registrations.mutations.updateAttendance, {
				id: registrationId,
				newStatus,
			});
			const registration = await t.run((ctx) => ctx.db.get(registrationId));
			expect(registration?.attendanceStatus).toBe(newStatus);
			expect(registration?.note).toBeUndefined();
			expect(await t.run((ctx) => ctx.db.query("points").collect())).toEqual([]);
			expect(await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).toEqual(
				[],
			);
		},
	);
});
