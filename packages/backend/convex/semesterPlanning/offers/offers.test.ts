import { MIDGARD_URL } from "@workspace/shared/constants";
import { MAX_OFFER_COMMENT_LENGTH } from "@workspace/shared/semester/limits";
import { describe, expect, it } from "vitest";
import {
	activityFor,
	applicationById,
	asUser,
	getProductId,
	grantRole,
	insertApplication,
	insertInternal,
	insertSemester,
	insertUser,
	refusalMessageFrom,
	setup,
	type TestBackend,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";

const offers = api.semesterPlanning.offers;

async function offerSetup() {
	const { t } = await setup();
	const editorUser = await insertUser(t, "kari@ifinavet.no");
	await grantRole(t, editorUser._id, "editor");
	await insertInternal(t, editorUser._id, "Bedriftskontakt");
	const semesterId = await insertSemester(t, {
		status: "open",
		termsUrl: `${MIDGARD_URL}/vilkar-v27`,
	});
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
	const applicationId = await insertApplication(t, semesterId, { assignedDate: "2027-02-09" });
	await getProductId(t, "regularEvent");
	return { t, semesterId, applicationId, editorUser, editor: asUser(t, editorUser) };
}

async function sendAndGetToken(
	editor: ReturnType<typeof asUser>,
	applicationId: Id<"companyApplications">,
): Promise<string> {
	const { linkToken } = await editor.mutation(offers.mutations.sendOffer, { applicationId });
	return linkToken;
}

async function scheduledJobs(t: TestBackend) {
	return t.run(async (ctx) => await ctx.db.system.query("_scheduled_functions").collect());
}

async function listOffers(t: TestBackend, applicationId: Id<"companyApplications">) {
	return t.run((ctx) =>
		ctx.db
			.query("companyApplicationOffers")
			.withIndex("by_applicationId", (q) => q.eq("applicationId", applicationId))
			.collect(),
	);
}

describe("send", () => {
	it("refuses when the application's event type has no product", async () => {
		const { t, applicationId, editor } = await offerSetup();
		await t.run(async (ctx) => {
			for (const product of await ctx.db.query("products").collect()) {
				await ctx.db.delete(product._id);
			}
		});

		expect(
			await refusalMessageFrom(editor.mutation(offers.mutations.sendOffer, { applicationId })),
		).toBe("Velg hva slags arrangement dere ønsker.");
		expect(await listOffers(t, applicationId)).toEqual([]);
	});

	it("makes an offer with a link for Navet to send, and emails nothing", async () => {
		const { t, applicationId, editor, editorUser } = await offerSetup();
		const productId = await getProductId(t, "regularEvent");

		const { offerId, linkToken: token } = await editor.mutation(offers.mutations.sendOffer, {
			applicationId,
		});

		const [offer] = await listOffers(t, applicationId);
		expect(offer).toMatchObject({
			date: "2027-02-09",
			productId,
			maxStudents: 40,
			status: "pending",
			sentBy: editorUser._id,
		});
		expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(offer?.linkToken).toBe(token);
		expect(offer?._id).toBe(offerId);
		const before = await scheduledJobs(t);
		expect(before.filter((job) => job.name.includes("offers"))).toEqual([]);
		const application = await applicationById(t, applicationId);
		expect(application.status).toBe("offer_sent");
		expect((await activityFor(t, applicationId)).at(-1)).toMatchObject({
			type: "status_changed",
			toStatus: "offer_sent",
			offerId: offer?._id,
		});
	});

	it("keeps the product price the offer was made at", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const productId = await getProductId(t, "regularEvent");
		const product = await t.run((ctx) => ctx.db.get(productId));

		await editor.mutation(offers.mutations.sendOffer, { applicationId });
		await t.run((ctx) => ctx.db.patch(productId, { unitPriceOre: 1 }));

		expect((await listOffers(t, applicationId))[0]?.productPriceOre).toBe(product?.unitPriceOre);
	});

	it("gives the same link again while the offer waits for an answer", async () => {
		const { t, applicationId, editor } = await offerSetup();

		const first = await editor.mutation(offers.mutations.sendOffer, { applicationId });
		const historyAfterFirst = (await activityFor(t, applicationId)).length;
		const second = await editor.mutation(offers.mutations.sendOffer, { applicationId });

		expect(second).toEqual(first);
		expect(await listOffers(t, applicationId)).toHaveLength(1);
		expect(await activityFor(t, applicationId)).toHaveLength(historyAfterFirst);
		expect(await t.query(offers.queries.getByToken, { token: first.linkToken })).toMatchObject({
			state: "pending",
		});
	});

	it.each([
		["no date", { assignedDate: undefined }, "Gi søknaden en dato før du sender tilbud."],
		[
			"a confirmed application",
			{ status: "confirmed" as const },
			"Kan ikke gå fra «Bekreftet» til «Tilbud opprettet».",
		],
		[
			"a withdrawn application",
			{ status: "withdrawn" as const },
			"Kan ikke gå fra «Arkivert» til «Tilbud opprettet».",
		],
	])("refuses %s", async (_case, overrides, expected) => {
		const { t, semesterId, editor } = await offerSetup();
		const applicationId = await insertApplication(t, semesterId, {
			assignedDate: "2027-02-11",
			...overrides,
		});

		expect(
			await refusalMessageFrom(editor.mutation(offers.mutations.sendOffer, { applicationId })),
		).toBe(expected);
		expect(await listOffers(t, applicationId)).toHaveLength(0);
	});

	it("is editor-only", async () => {
		const { t, applicationId } = await offerSetup();
		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");

		expect(
			await refusalMessageFrom(
				asUser(t, member).mutation(offers.mutations.sendOffer, { applicationId }),
			),
		).toContain("Unauthorized");
	});
});

describe("getByToken", () => {
	it("shows an open offer with the other open dates, and nothing private", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		const offer = await t.query(offers.queries.getByToken, { token });

		expect(offer).toMatchObject({
			state: "pending",
			companyName: "FJORDKODE AS",
			date: "2027-02-09",
			maxStudents: 40,
			venue: "campus",
			termsUrl: `${MIDGARD_URL}/vilkar-v27`,
			openDates: ["2027-02-11", "2027-02-16"],
		});
		expect(JSON.stringify(offer)).not.toMatch(/ingrid|faktura|\+47/);
	});

	it("leaves out dates another company has confirmed, but keeps dates only offered", async () => {
		const { t, semesterId, applicationId, editor } = await offerSetup();
		await insertApplication(t, semesterId, { assignedDate: "2027-02-11", status: "confirmed" });
		await insertApplication(t, semesterId, { assignedDate: "2027-02-16", status: "offer_sent" });
		const token = await sendAndGetToken(editor, applicationId);

		expect(await t.query(offers.queries.getByToken, { token })).toMatchObject({
			openDates: ["2027-02-16"],
		});
		expect(
			await refusalMessageFrom(
				t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-11"] }),
			),
		).toBe("Velg blant datoene i semesteret.");
	});

	it("answers «unknown» for a made-up token", async () => {
		const { t } = await offerSetup();
		expect(await t.query(offers.queries.getByToken, { token: "x".repeat(43) })).toEqual({
			state: "unknown",
		});
	});

	it("shows a withdrawn application's offer as inactive", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.run((ctx) => ctx.db.patch(applicationId, { status: "withdrawn" }));

		expect(await t.query(offers.queries.getByToken, { token })).toMatchObject({
			state: "inactive",
		});
	});

	it("shows an accepted offer as inactive once the application is withdrawn and reopened", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.accept, { token, acceptTerms: true });
		expect(await t.query(offers.queries.getByToken, { token })).toMatchObject({
			state: "accepted",
		});

		const applications = api.semesterPlanning.applications.mutations;
		await editor.mutation(applications.withdraw, { applicationId });
		await editor.mutation(applications.reopen, { applicationId });

		expect(await t.query(offers.queries.getByToken, { token })).toMatchObject({
			state: "inactive",
		});
	});
});

describe("accept", () => {
	it("confirms the application and snapshots the terms", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		await t.mutation(offers.mutations.accept, { token, acceptTerms: true });

		expect((await applicationById(t, applicationId)).status).toBe("confirmed");
		expect((await listOffers(t, applicationId))[0]).toMatchObject({
			status: "accepted",
			acceptedTermsUrl: `${MIDGARD_URL}/vilkar-v27`,
		});
		expect((await activityFor(t, applicationId)).at(-1)).toMatchObject({
			type: "status_changed",
			actor: "company",
			toStatus: "confirmed",
		});
	});

	it("accepting twice changes nothing the second time", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		await t.mutation(offers.mutations.accept, { token, acceptTerms: true });
		const historyAfterFirst = (await activityFor(t, applicationId)).length;
		await t.mutation(offers.mutations.accept, { token, acceptTerms: true });

		expect(await activityFor(t, applicationId)).toHaveLength(historyAfterFirst);
	});

	it("requires the terms to be accepted", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		expect(
			await refusalMessageFrom(t.mutation(offers.mutations.accept, { token, acceptTerms: false })),
		).toBe("Du må godta standardvilkårene for å godta datoen.");
	});

	it("refuses unknown and replaced links, and withdrawn applications", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const oldToken = await sendAndGetToken(editor, applicationId);
		await editor.mutation(api.semesterPlanning.applications.mutations.assignDate, {
			applicationId,
			date: "2027-02-11",
		});
		const newToken = await sendAndGetToken(editor, applicationId);

		expect(
			await refusalMessageFrom(
				t.mutation(offers.mutations.accept, { token: "y".repeat(43), acceptTerms: true }),
			),
		).toBe("Fant ikke tilbudet.");
		expect(
			await refusalMessageFrom(
				t.mutation(offers.mutations.accept, { token: oldToken, acceptTerms: true }),
			),
		).toBe("Tilbudet gjelder ikke lenger.");

		await t.run((ctx) => ctx.db.patch(applicationId, { status: "withdrawn" }));
		expect(
			await refusalMessageFrom(
				t.mutation(offers.mutations.accept, { token: newToken, acceptTerms: true }),
			),
		).toBe("Tilbudet gjelder ikke lenger.");
	});
});

describe("requestNewDate", () => {
	it("records the wish and its comment, and keeps the date held", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		await t.mutation(offers.mutations.requestNewDate, {
			token,
			dates: ["2027-02-16", "2027-02-11", "2027-02-16"],
			comment: " Maks 30 går også fint. ",
		});

		const application = await applicationById(t, applicationId);
		expect([application.status, application.assignedDate]).toEqual([
			"new_date_requested",
			"2027-02-09",
		]);
		expect((await listOffers(t, applicationId))[0]).toMatchObject({
			status: "new_date_requested",
			requestedDates: ["2027-02-16", "2027-02-11"],
		});
		expect((await activityFor(t, applicationId)).at(-1)?.comment).toBe("Maks 30 går også fint.");
	});

	it.each([
		["no dates", [], "Velg mellom én og ti datoer."],
		["a closed date", ["2027-01-19"], "Velg blant datoene i semesteret."],
		["a date outside the semester", ["2027-08-17"], "Velg blant datoene i semesteret."],
	])("refuses %s", async (_case, dates, expected) => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		expect(
			await refusalMessageFrom(t.mutation(offers.mutations.requestNewDate, { token, dates })),
		).toBe(expected);
	});

	it("refuses a second answer on the same link", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.accept, { token, acceptTerms: true });

		expect(
			await refusalMessageFrom(
				t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-16"] }),
			),
		).toBe("Dere har allerede godtatt tilbudet.");
	});
});

describe("confirmManually", () => {
	it("confirms the offered date after the company asked for another one", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-16"] });

		await editor.mutation(offers.mutations.confirmManually, {
			applicationId,
			comment: "Tar den første datoen likevel.",
		});

		expect(await applicationById(t, applicationId)).toMatchObject({
			status: "confirmed",
			assignedDate: "2027-02-09",
		});
		expect((await listOffers(t, applicationId))[0]?.status).toBe("accepted");
		expect(await refusalMessageFrom(t.mutation(offers.mutations.decline, { token }))).toBe(
			"Dere har allerede godtatt tilbudet. Ta kontakt med bedriftskontakten for å avlyse.",
		);
	});

	it("closes the newest offer, not an older one the company asked to change", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-16"] });
		await sendAndGetToken(editor, applicationId);

		await editor.mutation(offers.mutations.confirmManually, { applicationId, comment: "Ja." });

		const statuses = (await listOffers(t, applicationId)).map((offer) => offer.status);
		expect(statuses).toEqual(["new_date_requested", "accepted"]);
	});

	it("refuses internal members who are not editors", async () => {
		const { t, applicationId, editor } = await offerSetup();
		await sendAndGetToken(editor, applicationId);
		const member = await insertUser(t, "ola@ifinavet.no");
		await grantRole(t, member._id, "internal");

		expect(
			await refusalMessageFrom(
				asUser(t, member).mutation(offers.mutations.confirmManually, {
					applicationId,
					comment: "Ja",
				}),
			),
		).toContain("Unauthorized");
		expect((await applicationById(t, applicationId)).status).toBe("offer_sent");
	});

	it("confirms on the company's behalf and closes the offer without a terms snapshot", async () => {
		const { t, applicationId, editor, editorUser } = await offerSetup();
		await sendAndGetToken(editor, applicationId);

		await editor.mutation(offers.mutations.confirmManually, {
			applicationId,
			comment: "Svarte ja på e-post.",
		});

		expect((await applicationById(t, applicationId)).status).toBe("confirmed");
		const [offer] = await listOffers(t, applicationId);
		expect(offer?.status).toBe("accepted");
		expect(offer?.acceptedTermsUrl).toBeUndefined();
		expect((await activityFor(t, applicationId)).at(-1)).toMatchObject({
			actor: "internal",
			actorUserId: editorUser._id,
			toStatus: "confirmed",
			comment: "Svarte ja på e-post.",
		});
	});

	it("needs a comment and an open offer", async () => {
		const { applicationId, editor } = await offerSetup();

		expect(
			await refusalMessageFrom(
				editor.mutation(offers.mutations.confirmManually, { applicationId, comment: " " }),
			),
		).toBe("Skriv hvordan bedriften bekreftet.");
		expect(
			await refusalMessageFrom(
				editor.mutation(offers.mutations.confirmManually, { applicationId, comment: "Ja" }),
			),
		).toBe("Kan ikke gå fra «Søkt» til «Bekreftet».");
	});
});

describe("declineManually", () => {
	it("declines on the company's behalf, closes the offer and frees the date", async () => {
		const { t, semesterId, applicationId, editor, editorUser } = await offerSetup();
		await sendAndGetToken(editor, applicationId);

		await editor.mutation(offers.mutations.declineManually, {
			applicationId,
			comment: " Takket nei på e-post. ",
		});

		expect((await applicationById(t, applicationId)).status).toBe("declined");
		expect((await listOffers(t, applicationId))[0]?.status).toBe("declined");
		expect((await activityFor(t, applicationId)).at(-1)).toMatchObject({
			actor: "internal",
			actorUserId: editorUser._id,
			toStatus: "declined",
			comment: "Takket nei på e-post.",
		});
		const otherId = await insertApplication(t, semesterId, { orgNumber: "987654321" });
		await editor.mutation(api.semesterPlanning.applications.mutations.assignDate, {
			applicationId: otherId,
			date: "2027-02-09",
		});
		expect((await applicationById(t, otherId)).assignedDate).toBe("2027-02-09");
	});

	it("keeps the reason code on the offer, and works without one", async () => {
		const { t, applicationId, editor } = await offerSetup();
		await sendAndGetToken(editor, applicationId);

		await editor.mutation(offers.mutations.declineManually, {
			applicationId,
			comment: "På e-post.",
			reason: "price",
		});

		expect((await listOffers(t, applicationId))[0]?.declineReason).toBe("price");
	});

	it("refuses an unknown reason code, and a reason from a member who is not an editor", async () => {
		const { t, applicationId, editor } = await offerSetup();
		await sendAndGetToken(editor, applicationId);
		const member = await insertUser(t, "medlem@ifinavet.no");
		await grantRole(t, member._id, "internal");

		await expect(
			editor.mutation(offers.mutations.declineManually, {
				applicationId,
				comment: "På e-post.",
				// biome-ignore lint/suspicious/noExplicitAny: an unknown code is the case under test.
				reason: "cheaper" as any,
			}),
		).rejects.toThrow();
		const message = await refusalMessageFrom(
			asUser(t, member).mutation(offers.mutations.declineManually, {
				applicationId,
				comment: "På e-post.",
				reason: "price",
			}),
		);
		expect(message).toContain("Unauthorized");
		expect((await listOffers(t, applicationId))[0]?.declineReason).toBeUndefined();
	});

	it("declines an application that has asked for another date", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-16"] });

		await editor.mutation(offers.mutations.declineManually, { applicationId, comment: "Nei." });

		expect((await applicationById(t, applicationId)).status).toBe("declined");
		expect((await listOffers(t, applicationId))[0]?.status).toBe("declined");
	});

	it("closes the newest offer, not an older one the company asked to change", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-16"] });
		await sendAndGetToken(editor, applicationId);

		await editor.mutation(offers.mutations.declineManually, { applicationId, comment: "Nei." });

		const statuses = (await listOffers(t, applicationId)).map((offer) => offer.status);
		expect(statuses).toEqual(["new_date_requested", "declined"]);
	});

	it("needs a comment and an application that waits for the company", async () => {
		const { applicationId, editor } = await offerSetup();

		expect(
			await refusalMessageFrom(
				editor.mutation(offers.mutations.declineManually, { applicationId, comment: " " }),
			),
		).toBe("Skriv hvordan bedriften takket nei.");
		expect(
			await refusalMessageFrom(
				editor.mutation(offers.mutations.declineManually, { applicationId, comment: "Nei" }),
			),
		).toBe("Kan ikke gå fra «Søkt» til «Avslått av bedriften».");
	});

	it("refuses internal members who are not editors", async () => {
		const { t, applicationId, editor } = await offerSetup();
		await sendAndGetToken(editor, applicationId);
		const member = await insertUser(t, "ola@ifinavet.no");
		await grantRole(t, member._id, "internal");

		expect(
			await refusalMessageFrom(
				asUser(t, member).mutation(offers.mutations.declineManually, {
					applicationId,
					comment: "Nei",
				}),
			),
		).toContain("Unauthorized");
		expect((await applicationById(t, applicationId)).status).toBe("offer_sent");
	});
});

describe("decline", () => {
	it("declines the application for the company and frees the date", async () => {
		const { t, semesterId, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		await t.mutation(offers.mutations.decline, { token, comment: " Vi rekker det ikke i år. " });

		expect((await applicationById(t, applicationId)).status).toBe("declined");
		expect((await listOffers(t, applicationId))[0]?.status).toBe("declined");
		expect((await activityFor(t, applicationId)).at(-1)).toMatchObject({
			type: "status_changed",
			actor: "company",
			toStatus: "declined",
			comment: "Vi rekker det ikke i år.",
		});
		const other = await insertApplication(t, semesterId);
		await editor.mutation(api.semesterPlanning.applications.mutations.assignDate, {
			applicationId: other,
			date: "2027-02-09",
		});
		expect((await applicationById(t, other)).assignedDate).toBe("2027-02-09");
		expect(await t.query(offers.queries.getByToken, { token })).toMatchObject({
			state: "declined",
		});
	});

	it("keeps the reason code the company picked on the offer", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		await t.mutation(offers.mutations.decline, { token, reason: "date" });

		expect((await listOffers(t, applicationId))[0]?.declineReason).toBe("date");
	});

	it("declines without a reason code", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		await t.mutation(offers.mutations.decline, { token });

		expect((await listOffers(t, applicationId))[0]).toMatchObject({ status: "declined" });
		expect((await listOffers(t, applicationId))[0]?.declineReason).toBeUndefined();
	});

	it("is harmless twice, and works after asking for another date", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-16"] });

		await t.mutation(offers.mutations.decline, { token });
		const historyAfterFirst = (await activityFor(t, applicationId)).length;
		await t.mutation(offers.mutations.decline, { token });

		expect((await applicationById(t, applicationId)).status).toBe("declined");
		expect(await activityFor(t, applicationId)).toHaveLength(historyAfterFirst);
	});

	it("refuses an offer that is already accepted", async () => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.accept, { token, acceptTerms: true });

		expect(await refusalMessageFrom(t.mutation(offers.mutations.decline, { token }))).toBe(
			"Dere har allerede godtatt tilbudet. Ta kontakt med bedriftskontakten for å avlyse.",
		);
		expect((await applicationById(t, applicationId)).status).toBe("confirmed");
	});
});

describe("a comment from the company", () => {
	const answers = {
		requestNewDate: (t: TestBackend, token: string, comment: string) =>
			t.mutation(offers.mutations.requestNewDate, { token, dates: ["2027-02-16"], comment }),
		decline: (t: TestBackend, token: string, comment: string) =>
			t.mutation(offers.mutations.decline, { token, comment }),
	};
	const longest = "a".repeat(MAX_OFFER_COMMENT_LENGTH);

	it.each(["requestNewDate", "decline"] as const)("is limited in length on %s", async (answer) => {
		const { t, applicationId, editor } = await offerSetup();
		const token = await sendAndGetToken(editor, applicationId);

		expect(await refusalMessageFrom(answers[answer](t, token, `${longest}a`))).toBe(
			"Kommentaren kan ha høyst 1000 tegn.",
		);
		expect((await listOffers(t, applicationId))[0]?.status).toBe("pending");

		await answers[answer](t, token, ` ${longest} `);
		expect((await activityFor(t, applicationId)).at(-1)?.comment).toBe(longest);
	});

	it.each(["requestNewDate", "decline"] as const)(
		"is left out when blank on %s",
		async (answer) => {
			const { t, applicationId, editor } = await offerSetup();
			const token = await sendAndGetToken(editor, applicationId);

			await answers[answer](t, token, "  ");
			expect((await activityFor(t, applicationId)).at(-1)).not.toHaveProperty("comment");
		},
	);
});

describe("an old link", () => {
	const assignDate = api.semesterPlanning.applications.mutations.assignDate;

	/** The company asks for another date on the first offer, and the editor gives it one. */
	async function afterNewDateRequest() {
		const setup = await offerSetup();
		const { t, applicationId, editor } = setup;
		const oldToken = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.requestNewDate, { token: oldToken, dates: ["2027-02-16"] });
		await editor.mutation(assignDate, { applicationId, date: "2027-02-16" });
		return { ...setup, oldToken };
	}

	it("cannot withdraw a confirmed application after a newer offer is accepted", async () => {
		const { t, applicationId, editor, oldToken } = await afterNewDateRequest();
		const newToken = await sendAndGetToken(editor, applicationId);
		await t.mutation(offers.mutations.accept, { token: newToken, acceptTerms: true });

		expect(
			await refusalMessageFrom(t.mutation(offers.mutations.decline, { token: oldToken })),
		).toBe("Tilbudet gjelder ikke lenger.");
		expect((await applicationById(t, applicationId)).status).toBe("confirmed");
	});

	it("cannot decline once the editor has moved the application to another date", async () => {
		const { t, applicationId, oldToken } = await afterNewDateRequest();

		expect(
			await refusalMessageFrom(t.mutation(offers.mutations.decline, { token: oldToken })),
		).toBe("Tilbudet gjelder ikke lenger.");
		expect((await applicationById(t, applicationId)).status).toBe("applied");
	});

	it("cannot accept or ask for dates once a newer offer is sent", async () => {
		const { t, applicationId, editor, oldToken } = await afterNewDateRequest();
		await sendAndGetToken(editor, applicationId);

		expect(
			await refusalMessageFrom(
				t.mutation(offers.mutations.accept, { token: oldToken, acceptTerms: true }),
			),
		).toBe("Tilbudet gjelder ikke lenger.");
		expect(
			await refusalMessageFrom(
				t.mutation(offers.mutations.requestNewDate, { token: oldToken, dates: ["2027-02-11"] }),
			),
		).toBe("Tilbudet gjelder ikke lenger.");
		expect((await applicationById(t, applicationId)).status).toBe("offer_sent");
	});
});
