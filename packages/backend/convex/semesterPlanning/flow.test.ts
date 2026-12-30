import { MIDGARD_URL } from "@workspace/shared/constants";
import { afterEach, describe, expect, it, vi } from "vitest";
import { collectEmails, extractToken, mockEmailSending } from "../../test/confirmationEmails";
import {
	asUser,
	BILLING_ADDRESS,
	getProductId,
	getRefusalMessage,
	grantRole,
	insertInternal,
	insertUser,
	listActivity,
	loadApplication,
	setup,
	uploadLogo,
} from "../../test/fixtures";
import { stubRegistries, VALID_ORG_NUMBER } from "../../test/registryFetch";
import { api } from "../_generated/api";

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("the whole journey", () => {
	it("goes from a Hugin application to an event, with the full history", async () => {
		vi.useFakeTimers({ toFake: ["Date"] });
		vi.setSystemTime(Date.parse("2027-01-10T12:00:00Z"));
		const { t, companyId } = await setup();
		const editorUser = await insertUser(t, "kari@ifinavet.no");
		await grantRole(t, editorUser._id, "editor");
		await insertInternal(t, editorUser._id, "Bedriftskontakt");
		const editor = asUser(t, editorUser);
		const semesters = api.semesterPlanning.semesters.mutations;
		const applications = api.semesterPlanning.applications.mutations;
		const offers = api.semesterPlanning.offers.mutations;

		const semesterId = await editor.mutation(semesters.create, { year: 2027, term: "spring" });
		await editor.mutation(semesters.updateSettings, {
			semesterId,
			applicationDeadline: "2026-12-04",
			termsUrl: `${MIDGARD_URL}/vilkar`,
			defaultEventStartTime: "16:15",
		});
		await editor.mutation(semesters.setStatus, { semesterId, status: "open" });

		stubRegistries();
		const sendEmail = mockEmailSending();
		await t.action(api.semesterPlanning.applications.submit.submit, {
			semesterId,
			submissionId: "journey-submission-1",
			form: {
				orgNumber: VALID_ORG_NUMBER,
				newCompany: {
					displayName: "Fjordkode",
					description: "<p>Betaling</p>",
					logo: await uploadLogo(t),
				},
				contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no", phone: "+47 412 34 567" },
				productId: await getProductId(t, "regularEvent"),
				minStudents: 25,
				maxStudents: 40,
				description: "Presentasjon og kodeoppgave.",
				availableDates: ["2027-02-09", "2027-02-16"],
				venue: "campus",
				wantsToUseEscape: "no",
				foodAndDrinks: true,
				foodPurchasedBy: "company",
				billing: { ...BILLING_ADDRESS, ehfInvoice: false },
				targetDegrees: [],
				targetStudyPrograms: [],
				consent: true,
			},
		});
		const token = extractToken(collectEmails(sendEmail)[0]?.html);
		await t.mutation(api.semesterPlanning.applications.confirmation.confirm, { token });
		const [application] = await t.run((ctx) => ctx.db.query("companyApplications").collect());
		const applicationId = application?._id;
		if (!applicationId) throw new Error("The application was not saved.");

		await editor.mutation(applications.assignDate, { applicationId, date: "2027-02-09" });
		const firstOffer = await editor.mutation(offers.sendOffer, { applicationId });
		await t.mutation(offers.requestNewDate, {
			token: firstOffer.linkToken,
			dates: ["2027-02-16"],
		});

		await editor.mutation(applications.assignDate, { applicationId, date: "2027-02-16" });
		const secondOffer = await editor.mutation(offers.sendOffer, { applicationId });
		await t.mutation(offers.accept, { token: secondOffer.linkToken, acceptTerms: true });
		expect(
			await getRefusalMessage(t.mutation(offers.decline, { token: firstOffer.linkToken })),
		).toBe("Tilbudet gjelder ikke lenger.");

		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		const eventId = await editor.mutation(applications.createEvent, { applicationId });

		const final = await loadApplication(t, applicationId);
		expect(final).toMatchObject({ status: "confirmed", assignedDate: "2027-02-16", eventId });
		expect(await t.run((ctx) => ctx.db.get(eventId))).toMatchObject({
			eventStart: Date.parse("2027-02-16T15:15:00Z"),
			hostingCompany: companyId,
		});
		expect(
			(await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())).map(
				(job) => job.name,
			),
		).toEqual([
			"semesterPlanning/interest/emails:notifyApplicationsOpen",
			"semesterPlanning/applications/confirmation:purgeExpiredConfirmations",
			"iam/notifications:sendMessage",
			"events/mutations:syncRegistrationPhase",
		]);

		const history = (await listActivity(t, applicationId)).map((row) =>
			[row.type, row.actor, row.toStatus ?? row.date ?? ""].join(" "),
		);
		expect(history).toEqual([
			"submitted company ",
			"date_assigned internal 2027-02-09",
			"status_changed internal offer_sent",
			"status_changed company new_date_requested",
			"status_changed internal applied",
			"date_assigned internal 2027-02-16",
			"status_changed internal offer_sent",
			"status_changed company confirmed",
			"event_linked internal ",
		]);
	});
});
