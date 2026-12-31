import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import {
	DAY_IN_MS,
	getProductId,
	insertApplication,
	insertEvent,
	insertFoodItem,
	insertOrganizer,
	insertRegistration,
	insertSemester,
	insertUser,
	requireValue,
	runLive,
	setup,
	uploadLogo,
} from "../../../test/fixtures";
import { api } from "../../_generated/api";

const eventStart = Date.parse("2027-01-20T16:15:00Z");
const event = "Kveld med Testbedrift";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupEvent(overrides: Parameters<typeof insertEvent>[2] = {}) {
	const { t, companyId } = await setup();
	const intern = await setupMember(t, { firstName: "Kari" });
	const productId = await getProductId(t, "regularEvent");
	const productName = await t.run(async (ctx) => (await ctx.db.get(productId))?.name ?? "");
	const foodItem = await insertFoodItem(t);
	const foodName = await t.run(async (ctx) => (await ctx.db.get(foodItem))?.name ?? "");
	const eventId = await insertEvent(t, companyId, {
		title: event,
		teaser: "Bli med",
		eventStart,
		foodItem,
		...overrides,
	});
	await insertOrganizer(t, eventId, intern._id);
	return {
		t,
		companyId,
		intern,
		eventId,
		newEvent: {
			title: "Kurs i Convex",
			company: "Testbedrift",
			date: "2027-02-02",
			time: "17:15",
			registrationDate: "2027-01-19",
			registrationTime: "12:00",
			seats: 40,
			food: foodName,
			product: productName,
			responsible: "Kari",
		},
		getEvent: () => t.run((ctx) => ctx.db.get(eventId)),
		findNewEvent: () =>
			runLive(t, async (ctx) =>
				(await ctx.db.query("events").collect()).find(({ _id }) => _id !== eventId),
			),
		listOrganizers: () => runLive(t, (ctx) => ctx.db.query("eventOrganizers").collect()),
	};
}

describe("creating an event", () => {
	it("saves a draft with the responsible person", async () => {
		const { intern, newEvent, findNewEvent, listOrganizers } = await setupEvent();
		await intern.runAction("events.create", newEvent);
		const savedEvent = await findNewEvent();
		expect(savedEvent).toMatchObject({
			title: "Kurs i Convex",
			published: false,
			eventStart: Date.parse("2027-02-02T16:15:00Z"),
			registrationOpens: Date.parse("2027-01-19T11:00:00Z"),
			participationLimit: 40,
		});
		expect(await listOrganizers()).toContainEqual(
			expect.objectContaining({
				eventId: savedEvent?._id,
				userId: intern._id,
				role: "hovedansvarlig",
			}),
		);
	});

	it.each([
		["a publication without texts", { isPublished: true }, "kan ikke publiseres"],
		["a start in the past", { date: "2026-12-01" }, "frem i tid"],
		["registration after the start", { registrationDate: "2027-02-03" }, "før påmeldingen"],
		["unknown food", { food: "Østers" }, "Fant ikke matvalget"],
		["an unknown colleague", { responsible: "Per" }, "Fant ingen interne"],
	])("refuses %s", async (_, change, problem) => {
		const { intern, newEvent, findNewEvent } = await setupEvent();
		expect(await intern.getProblem("events.create", { ...newEvent, ...change })).toContain(problem);
		expect(await findNewEvent()).toBeNull();
	});
});

describe("changing an event", () => {
	it("changes texts after the start, but not the terms the students signed up for", async () => {
		const { intern, getEvent } = await setupEvent({ eventStart: Date.now() - DAY_IN_MS });
		await intern.runAction("events.update", { event, teaser: "Takk for sist" });
		expect(await getEvent()).toMatchObject({ teaser: "Takk for sist" });
		const terms = {
			seats: 90,
			date: "2027-02-01",
			externalUrl: "https://example.com/meld-deg-pa",
		};
		for (const [field, value] of Object.entries(terms))
			expect(await intern.getProblem("events.update", { event, [field]: value })).toContain(
				"har startet",
			);
	});

	it("moves the event to another company", async () => {
		const { t, intern, eventId, getEvent } = await setupEvent();
		const logo = await uploadLogo(t);
		const newCompanyId = await t.run(async (ctx) =>
			ctx.db.insert("companies", {
				name: "Fjordkode",
				orgNumber: 923609016,
				description: "Lager programvare",
				logo: await ctx.db.insert("companyLogos", { name: "logo.png", image: logo }),
				mainSponsor: false,
			}),
		);
		const { card } = await intern.runAction("events.update", { event, company: "Fjordkode" });
		expect(card?.changes).toEqual([{ label: "Bedrift", from: "Testbedrift", to: "Fjordkode" }]);
		expect(await getEvent()).toMatchObject({ _id: eventId, hostingCompany: newCompanyId });
	});

	it("moves the registration to another website and back", async () => {
		const { t, intern, eventId, getEvent } = await setupEvent();
		const externalUrl = "https://example.com/meld-deg-pa";
		await intern.runAction("events.update", { event, externalUrl });
		expect(await getEvent()).toMatchObject({ externalEvent: true, externalUrl });
		await intern.runAction("events.update", { event, hasOwnRegistration: true });
		expect(await getEvent()).toMatchObject({ externalEvent: false });
		await insertRegistration(t, eventId, (await insertUser(t, "a@uio.example"))._id, "registered");
		expect(await intern.getProblem("events.update", { event, externalUrl })).toContain(
			"kan ikke flyttes",
		);
		expect(
			await intern.getProblem("events.update", { event, externalUrl: "javascript:alert(1)" }),
		).not.toBeNull();
	});

	it("keeps the registration while a student has an offer of a seat", async () => {
		const { t, intern, eventId, getEvent } = await setupEvent();
		await insertRegistration(t, eventId, (await insertUser(t, "a@uio.example"))._id, "pending");
		expect(
			await intern.getProblem("events.update", { event, externalUrl: "https://example.com/a" }),
		).toContain("kan ikke flyttes");
		expect(await getEvent()).toMatchObject({ externalEvent: false });
	});

	it("moves the registration back from an external event without a link", async () => {
		const { intern, getEvent } = await setupEvent({ externalEvent: true, externalUrl: undefined });
		const { card } = await intern.runAction("events.update", { event, hasOwnRegistration: true });
		expect(card?.changes).toMatchObject([{ label: "Påmelding", from: "Ekstern, uten lenke" }]);
		expect(await getEvent()).toMatchObject({ externalEvent: false });
	});

	it("finds an upcoming event behind hundreds of recent ones", async () => {
		const { t, companyId, intern, getEvent } = await setupEvent();
		for (let index = 0; index < 300; index++)
			await insertEvent(t, companyId, { title: "Gammelt", eventStart: Date.now() - DAY_IN_MS });
		await intern.runAction("events.update", { event, teaser: "Ny intro" });
		expect(await getEvent()).toMatchObject({ teaser: "Ny intro" });
	});

	it("removes an organizer, and says when nobody is left", async () => {
		const { t, intern, eventId, listOrganizers } = await setupEvent();
		const helper = await setupMember(t, { firstName: "Ola" });
		await insertOrganizer(t, eventId, helper._id, "medhjelper");
		const { card } = await intern.runAction("events.removeOrganizer", { event, person: "Ola" });
		expect(card?.changes.map(({ label }) => label)).toEqual(["Navn", "Rolle"]);
		expect((await listOrganizers()).map(({ userId }) => userId)).toEqual([intern._id]);
		expect(await intern.getProblem("events.removeOrganizer", { event, person: "Ola" })).toContain(
			"Fant ikke arrangøren",
		);
		const last = await intern.runAction("events.removeOrganizer", { event, person: "Kari" });
		expect(last.card?.changes).toContainEqual({
			label: "Etterpå",
			to: "Arrangementet har ingen arrangører",
		});
		expect(await listOrganizers()).toEqual([]);
	});

	it("unpublishes and publishes", async () => {
		const { intern, getEvent } = await setupEvent({ description: "<p>Alt om kvelden</p>" });
		await intern.runAction("events.setPublished", { event, isPublished: false });
		expect(await getEvent()).toMatchObject({ published: false });
		await intern.runAction("events.setPublished", { event, isPublished: true });
		expect(await getEvent()).toMatchObject({ published: true });
	});

	it("adds an organizer and keeps the others", async () => {
		const { t, intern, listOrganizers } = await setupEvent();
		const colleague = await setupMember(t, { firstName: "Ola" });
		const input = { event, person: "Ola", role: "medhjelper" };
		await intern.runAction("events.setOrganizer", input);
		const organizers = await listOrganizers();
		expect(new Set(organizers.map(({ userId }) => userId))).toEqual(
			new Set([intern._id, colleague._id]),
		);
		expect(await intern.getProblem("events.setOrganizer", input)).toContain("allerede");
	});

	it("adds food once", async () => {
		const { intern } = await setupEvent();
		await intern.runAction("events.addFood", { name: "Falafel" });
		expect(await intern.getProblem("events.addFood", { name: "falafel" })).toContain("allerede");
	});
});

describe("sending email", () => {
	it("says how many get the reminder, and saves the text without sending", async () => {
		const { t, intern, eventId } = await setupEvent();
		for (const address of ["a@uio.example", "b@uio.example"])
			await insertRegistration(t, eventId, (await insertUser(t, address))._id, "registered");
		const waitingStudent = await insertUser(t, "c@uio.example");
		await insertRegistration(t, eventId, waitingStudent._id, "waitlist");
		await intern.runAction("events.saveReminder", { event, text: "Ta med PC" });
		const id = await intern.createProposal("events.sendReminder", { event });
		expect((await intern.get(id))?.card).toMatchObject({
			title: "Send påminnelse på e-post til 2 påmeldte",
			changes: expect.arrayContaining([{ label: "Ekstra tekst", to: "Ta med PC" }]),
		});
	});

	it("shows the whole invitation before the company gets it, and sends it once", async () => {
		const { t, intern, eventId, newEvent } = await setupEvent();
		await insertOrganizer(t, eventId, (await insertUser(t, "ola@ifinavet.no"))._id, "medhjelper");
		const listEmails = () => t.run((ctx) => ctx.db.query("eventPlanningEmails").collect());
		const input = {
			event,
			contactName: "Ada Eksempel",
			contactEmail: "ada@example.test",
			product: newEvent.product,
		};
		expect(await intern.getProblem("events.sendInvitation", { event })).not.toBeNull();
		const id = await intern.createProposal("events.sendInvitation", input);
		expect(await listEmails()).toEqual([]);
		const { card } = (await intern.get(id)) ?? {};
		expect(card?.title).toBe(`Send e-post til Ada Eksempel om ${event}`);
		await intern.confirm(id);
		const [email, ...otherEmails] = await listEmails();
		expect(otherEmails).toEqual([]);
		expect(email).toMatchObject({ kind: "invitation" });
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "E-post til", to: "ada@example.test" },
				{ label: "Emne", to: email?.envelope.subject },
				{ label: "Tekst", to: email?.envelope.text },
			]),
		);
		expect(await intern.getProblem("events.sendInvitation", input)).toContain("allerede sendt");
	});
});

describe("an invitation after the host company was replaced", () => {
	it("never goes to the contact of the previous company", async () => {
		const { t, intern, eventId, newEvent } = await setupEvent();
		await insertOrganizer(t, eventId, (await insertUser(t, "ola@ifinavet.no"))._id, "medhjelper");
		await intern.runAction("events.sendInvitation", {
			event,
			contactName: "Ada Eksempel",
			contactEmail: "ada@example.test",
			product: newEvent.product,
		});
		await t.run(async (ctx) => {
			const { _id, _creationTime, ...company } = requireValue(
				await ctx.db.query("companies").first(),
			);
			const hostingCompany = await ctx.db.insert("companies", {
				...company,
				name: "Ny bedrift",
				orgNumber: company.orgNumber + 1,
			});
			await ctx.db.patch(eventId, { hostingCompany });
		});
		const { product } = newEvent;
		const input = { event, product };
		for (const incompleteInput of [input, { ...input, contactName: "Bo Ny" }])
			expect(await intern.getProblem("events.sendInvitation", incompleteInput)).toContain(
				"kontaktperson",
			);
		const { card } = await intern.runAction("events.sendInvitation", {
			event,
			product,
			contactName: "Bo Ny",
			contactEmail: "bo@example.test",
		});
		expect(card?.changes).toContainEqual({ label: "E-post til", to: "bo@example.test" });
		const emails = await t.run((ctx) => ctx.db.query("eventPlanningEmails").collect());
		expect(emails.map(({ envelope }) => envelope.to)).toEqual([
			"ada@example.test",
			"bo@example.test",
		]);
	});
});

describe("an invitation that starts from an application", () => {
	it.each([
		["the applicant that hosts the event", true, "ingrid@fjordkode.no"],
		["nobody when another company hosts it", false, null],
	])("suggests the contact of %s", async (_, isHost, recipient) => {
		const { t, intern, eventId, newEvent } = await setupEvent();
		await insertOrganizer(t, eventId, (await insertUser(t, "ola@ifinavet.no"))._id, "medhjelper");
		const semesterId = await insertSemester(t);
		const { hostingCompany } = requireValue(await t.run((ctx) => ctx.db.get(eventId)));
		await insertApplication(t, semesterId, {
			eventId,
			...(isHost ? { companyId: hostingCompany } : {}),
		});
		const input = { event, product: newEvent.product };
		if (!recipient)
			return expect(await intern.getProblem("events.sendInvitation", input)).toContain(
				"kontaktperson",
			);
		const { card } = await intern.runAction("events.sendInvitation", input);
		expect(card?.changes).toContainEqual({ label: "E-post til", to: recipient });
	});
});

describe("answers from the company", () => {
	async function setupSubmission() {
		const scenario = await setupEvent({ published: false, description: "" });
		const { t, intern, eventId, newEvent } = scenario;
		await insertOrganizer(t, eventId, (await insertUser(t, "ola@ifinavet.no"))._id, "medhjelper");
		await intern.runAction("events.sendInvitation", {
			event,
			contactName: "Ada Eksempel",
			contactEmail: "ada@example.test",
			product: newEvent.product,
		});
		const readToken = async (kind: "invitation" | "confirmation") => {
			const emails = await t.run((ctx) => ctx.db.query("eventPlanningEmails").collect());
			const url = requireValue(emails.find((email) => email.kind === kind)?.url);
			return requireValue(new URLSearchParams(new URL(url).hash.slice(1)).get("token"));
		};
		const token = await readToken("invitation");
		const form = requireValue(await t.mutation(api.events.planning.public.get, { token }));
		await t.mutation(api.events.planning.public.submit, {
			token,
			submissionId: crypto.randomUUID(),
			revision: form.revision,
			answers: {
				...form.answers,
				title: "Bli kjent med oss",
				teaser: "Møt utviklerne våre",
				description: "<p>Faglig <strong>innhold</strong></p>",
				capacity: 35,
				language: "Norsk",
				alcohol: "no",
				ageRestriction: "none",
				notes: "Vi tar med roll-up",
			},
		});
		const confirm = async () =>
			t.mutation(api.events.planning.public.confirm, { token: await readToken("confirmation") });
		return { ...scenario, confirm };
	}
	const input = { event, registrationDate: "2027-01-06", registrationTime: "12:00" };

	it("are shown in full and published", async () => {
		const { intern, getEvent, confirm } = await setupSubmission();
		expect(await intern.getProblem("events.approvePlanning", input)).toContain("ingen svar");
		await confirm();
		const { card } = await intern.runAction("events.approvePlanning", input);
		expect(card?.title).toBe("Godkjenn svarene fra bedriften og publiser Bli kjent med oss");
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "Beskrivelse", to: "Faglig innhold" },
				{ label: "Plasser", to: "35" },
				{ label: "Påmeldingen åpner", to: "onsdag 6. januar kl. 12:00" },
				expect.objectContaining({ to: "Vi tar med roll-up" }),
			]),
		);
		expect(await getEvent()).toMatchObject({
			title: "Bli kjent med oss",
			published: true,
			participationLimit: 35,
			registrationOpens: Date.parse("2027-01-06T11:00:00Z"),
		});
		expect(
			await intern.getProblem("events.approvePlanning", { ...input, event: "Bli kjent" }),
		).toContain("ingen svar");
	});

	it("warn when someone changed the event after the company answered", async () => {
		const { t, intern, eventId, getEvent, confirm } = await setupSubmission();
		await confirm();
		const id = await intern.createProposal("events.approvePlanning", input);
		await t.run((ctx) => ctx.db.patch(eventId, { location: "Escape" }));
		await intern.confirm(id);
		expect(await getEvent()).toMatchObject({ published: false });
		const proposal = await intern.get(id);
		expect(proposal?.isOutdated).toBe(true);
		expect(proposal?.card.changes[0]?.label).toBe("Endret etter at bedriften svarte");
	});

	it("can be corrected before they are approved", async () => {
		const { t, intern, getEvent, confirm } = await setupSubmission();
		const correction = { event, capacity: 30, teaser: "Møt oss", description: "Nytt **innhold**" };
		expect(await intern.getProblem("events.correctAnswers", correction)).toContain("ingen svar");
		await confirm();
		const { card } = await intern.runAction("events.correctAnswers", correction);
		expect(card?.changes).toEqual(
			expect.arrayContaining([
				{ label: "Plasser", from: "35", to: "30" },
				expect.objectContaining({ from: "Møt utviklerne våre", to: "Møt oss" }),
				expect.objectContaining({ from: "Faglig innhold", to: "Nytt **innhold**" }),
			]),
		);
		expect(card?.changes).toHaveLength(3);
		expect(await getEvent()).toMatchObject({ published: false, title: event });
		expect(await intern.getProblem("events.correctAnswers", { event, capacity: 30 })).toContain(
			"allerede er",
		);
		expect(
			await intern.getProblem("events.correctAnswers", { event, capacity: -1 }),
		).not.toBeNull();
		await intern.runAction("events.approvePlanning", input);
		expect(await getEvent()).toMatchObject({
			participationLimit: 30,
			teaser: "Møt oss",
			description: expect.stringContaining("<strong>innhold</strong>"),
		});
		const submissions = await t.run((ctx) => ctx.db.query("eventPlanningSubmissions").collect());
		expect(submissions).toMatchObject([{ status: "approved" }]);
	});

	it("say how many on the waitlist are offered a seat", async () => {
		const { t, intern, eventId, confirm } = await setupSubmission();
		await confirm();
		await t.run((ctx) => ctx.db.patch(eventId, { participationLimit: 34 }));
		for (const address of ["a@uio.example", "b@uio.example"])
			await insertRegistration(t, eventId, (await insertUser(t, address))._id, "waitlist");
		const { card } = await intern.runAction("events.approvePlanning", input);
		expect(card?.title).toBe(
			"Godkjenn svarene, publiser Bli kjent med oss og tilby 1 på ventelisten plass",
		);
	});

	it.each([
		["events.resolveManually", { event, note: "Avklart på telefon" }],
		["events.reopenPlanning", { event }],
		["events.sendInvitation", { event, contactEmail: "eva@example.test" }],
	])("are lost with %s, and the card says so", async (action, request) => {
		const { intern, confirm } = await setupSubmission();
		const lostLink = { label: "Lenken bedriften har fått", to: "Slutter å virke" };
		const lostAnswers = { label: "Svarene fra bedriften", to: "Kan ikke lenger godkjennes" };
		const id = await intern.createProposal(action, request);
		const { changes } = (await intern.get(id))?.card ?? {};
		expect(changes).toContainEqual(lostLink);
		expect(changes).not.toContainEqual(lostAnswers);
		await confirm();
		const { card } = await intern.runAction(action, request);
		expect(card?.changes).toEqual(expect.arrayContaining([lostLink, lostAnswers]));
		expect(await intern.getProblem("events.approvePlanning", input)).not.toBeNull();
	});

	it("do not exist before the company has answered", async () => {
		const { intern } = await setupEvent();
		expect(await intern.getProblem("events.approvePlanning", input)).toContain("ingen svar");
	});

	it("are replaced by a note, and can be asked for again", async () => {
		const { t, intern } = await setupSubmission();
		const getStatus = () =>
			t.run(async (ctx) => (await ctx.db.query("eventPlanning").first())?.status);
		await intern.runAction("events.resolveManually", { event, note: "Avklart på telefon" });
		expect(await getStatus()).toBe("manual");
		await intern.runAction("events.reopenPlanning", { event });
		expect(await getStatus()).toBe("preparing");
		expect(await intern.getProblem("events.reopenPlanning", { event })).toContain("allerede");
	});
});

describe("closing the feedback form", () => {
	it("needs an answer first", async () => {
		const { t, intern, eventId } = await setupEvent({ eventStart: Date.now() - DAY_IN_MS });
		expect(await intern.getProblem("events.closeFeedback", { event })).toContain("ikke åpent");
		const campaignId = await t.run((ctx) =>
			ctx.db.insert("feedbackCampaigns", {
				eventId,
				status: "open",
				generation: 1,
				opensAt: Date.now() - 1000,
				closesAt: Date.now() + DAY_IN_MS,
			}),
		);
		expect(await intern.getProblem("events.closeFeedback", { event })).toContain("minst én");
		await t.run((ctx) =>
			ctx.db.insert("feedbackInvites", {
				campaignId,
				responded: true,
				bounced: false,
				complained: false,
				delivered: true,
				sent: true,
			}),
		);
		await intern.runAction("events.closeFeedback", { event });
		expect(await t.run((ctx) => ctx.db.get(campaignId))).toMatchObject({ status: "closed" });
	});
});
