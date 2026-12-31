import { DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { stubFakeModel } from "../../../test/fakeModel";
import { getRefusalMessage, insertApplication, insertUser, runLive } from "../../../test/fixtures";
import { PLAN_DATE, setupPlan } from "../../../test/semesterPlan";
import { api, internal } from "../../_generated/api";
import type { ActionCtx } from "../../functions";
import { formatData, type LookupResult } from "./define";
import { semesterPlan } from "./semesterPlan";

const spring = { semester: "vår", year: 2027 };
const LINK_TOKEN = "hemmelig-lenke";
const NOTES = "Ring etter klokka tolv.";
const PHONE = "+4741234567";
const BILLING_EMAIL = "faktura@fjordkode.no";
const COMMENT = "Vi kan bare i mars.";
const DESCRIPTION = "Presentasjon og kodeoppgave.";

type Member = Awaited<ReturnType<typeof setupMember>>;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
	vi.stubEnv("OPENROUTER_API_KEY", "key");
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

async function findPlan({ caller }: Pick<Member, "caller">, company?: string, isChannel = false) {
	const found = await semesterPlan.find(
		{ runQuery: caller.query } as unknown as ActionCtx,
		{ ...spring, company },
		isChannel,
	);
	return [found].flat() as LookupResult[];
}

const readData = (found?: LookupResult) => JSON.parse(formatData(found?.data));

async function setupApplications() {
	const plan = await setupPlan();
	const { t, leader, semesterId } = plan;
	const application = await plan.getApplication();
	await t.run(async (ctx) => {
		const applicationId = application._id;
		await ctx.db.patch(applicationId, {
			status: "new_date_requested",
			assignedDate: PLAN_DATE,
			responsibleUserId: leader._id,
			internalNotes: NOTES,
			datePreferences: "Helst tidlig i semesteret",
		});
		await ctx.db.insert("companyApplicationOffers", {
			applicationId,
			date: PLAN_DATE,
			productId: application.productId,
			maxStudents: 40,
			linkToken: LINK_TOKEN,
			sentAt: Date.now() - DAY_MS,
			sentBy: leader._id,
			status: "new_date_requested",
			respondedAt: Date.now(),
			requestedDates: ["2027-03-02"],
		});
		await ctx.db.insert("companyApplicationActivity", {
			applicationId,
			type: "status_changed",
			actor: "company",
			fromStatus: "offer_sent",
			toStatus: "new_date_requested",
			comment: COMMENT,
		});
	});
	const insertOther = (name: string, overrides: Parameters<typeof insertApplication>[2]) =>
		insertApplication(t, semesterId, {
			registry: { ...application.registry, name },
			orgNumber: "923609016",
			...overrides,
		});
	await insertOther("DNB BANK ASA", { status: "confirmed", assignedDate: "2027-02-16" });
	await insertOther("NEI TAKK AS", {
		status: "rejected",
		rejectionReason: "late",
		assignedDate: PLAN_DATE,
	});
	const intern = await setupMember(t, { firstName: "Ola" });
	return { ...plan, application, intern };
}

describe("applications in the semester plan", () => {
	it("gives a planner every application, with the offer and what the company answered", async () => {
		const { leader, application } = await setupApplications();
		const [found, ...others] = await findPlan(leader);
		expect(others).toEqual([]);
		expect(found).toMatchObject({ path: "/semesterplan", isRestricted: true });
		const data = readData(found);
		expect(data).toMatchObject({
			applicationPeriod: "åpen",
			defaultEventStartTime: "16:15",
			applicationCounts: { "Ny dato ønsket": 1, Bekreftet: 1, "Avslått av Navet": 1 },
		});
		expect(data.applicationNotice).toBeUndefined();
		expect(data.applications).toEqual([
			{
				applicationId: application._id,
				company: "FJORDKODE AS",
				status: "Ny dato ønsket",
				date: PLAN_DATE,
				product: "Ordinær bedriftspresentasjon",
				responsible: expect.stringContaining("Lea"),
				students: "25–40",
				contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no" },
				submittedAt: "29.12.2026 11:00",
				availableDates: [PLAN_DATE, "2027-02-16"],
				datePreferences: "Helst tidlig i semesteret",
				offer: {
					date: PLAN_DATE,
					sentAt: "28.12.2026 11:00",
					respondedAt: "29.12.2026 11:00",
					requestedDates: ["2027-03-02"],
				},
				companyComment: COMMENT,
			},
			expect.objectContaining({ company: "DNB BANK ASA", status: "Bekreftet", date: "2027-02-16" }),
			expect.objectContaining({ company: "NEI TAKK AS", rejectionReason: "For sen søknad" }),
		]);
		expect(data.applications[1].availableDates).toBeUndefined();
		expect(data.applications[2].date).toBeUndefined();
		expect(formatData(data)).not.toContain(LINK_TOKEN);
	});

	it("gives an internal only what the plan in Bifrost shows them", async () => {
		const { intern } = await setupApplications();
		const [found] = await findPlan(intern);
		const data = readData(found);
		expect(found?.isRestricted).toBe(false);
		expect(data.applicationNotice).toContain("bare aktive søknader");
		expect(data.applicationCounts).toEqual({ "Ny dato ønsket": 1, Bekreftet: 1 });
		expect(data.applications).toEqual([
			{
				company: "FJORDKODE AS",
				status: "Ny dato ønsket",
				date: PLAN_DATE,
				product: "Ordinær bedriftspresentasjon",
				maxStudents: 40,
				responsible: expect.stringContaining("Lea"),
			},
			{
				company: "DNB BANK ASA",
				status: "Bekreftet",
				date: "2027-02-16",
				product: "Ordinær bedriftspresentasjon",
				maxStudents: 40,
			},
		]);
	});

	it("gives a planner the whole application from one company", async () => {
		const { leader, application } = await setupApplications();
		const found = await findPlan(leader, "fjordkode");
		expect(found).toHaveLength(1);
		expect(found[0]).toMatchObject({
			title: "Søknad fra FJORDKODE AS våren 2027",
			path: `/semesterplan/soknad/${application._id}`,
			isRestricted: true,
		});
		const data = readData(found[0]);
		expect(data).toMatchObject({
			description: DESCRIPTION,
			venue: "På campus (IFI)",
			contact: { phone: PHONE },
			billing: { email: BILLING_EMAIL, reference: "PO-2027-014" },
			internalNotes: NOTES,
			history: [
				{
					label: "Søknadsstatus endret",
					detail: "Tilbud opprettet → Ny dato ønsket",
					comment: COMMENT,
					actor: "bedriften",
				},
			],
		});
		expect(data.applicationNotice).toBeUndefined();
		expect(formatData(data)).not.toContain(LINK_TOKEN);
	});

	it("leaves out the phone number, billing and notes in a channel", async () => {
		const { leader } = await setupApplications();
		const [found] = await findPlan(leader, "fjordkode", true);
		const data = readData(found);
		expect(data).toMatchObject({
			description: DESCRIPTION,
			contact: { name: "Ingrid Solberg", email: "ingrid@fjordkode.no" },
			applicationNotice: expect.stringContaining("utelatt"),
		});
		for (const secret of [PHONE, BILLING_EMAIL, NOTES, LINK_TOKEN])
			expect(formatData(data)).not.toContain(secret);
	});

	it("says who wrote each comment, and leaves out those from Navet in a channel", async () => {
		const { leader, application } = await setupApplications();
		const comment = "De svarte aldri på telefonen.";
		await leader.caller.mutation(api.semesterPlanning.applications.mutations.reject, {
			applicationId: application._id,
			comment,
		});
		const readHistory = async (isChannel: boolean) =>
			readData((await findPlan(leader, "fjordkode", isChannel))[0]).history;
		expect(await readHistory(false)).toMatchObject([
			{ actor: "bedriften", comment: COMMENT },
			{ actor: "Navet", comment },
		]);
		const channelHistory = await readHistory(true);
		expect(channelHistory).toMatchObject([
			{ actor: "bedriften", comment: COMMENT },
			{ actor: "Navet", detail: "Ny dato ønsket → Avslått av Navet" },
		]);
		expect(channelHistory[1]).not.toHaveProperty("comment");
	});

	it("gives an internal no content and no rejected application when they ask for a company", async () => {
		const { intern } = await setupApplications();
		const [found] = await findPlan(intern, "fjordkode");
		expect(found?.path).toBe("/semesterplan");
		for (const secret of [DESCRIPTION, "ingrid@", PHONE, BILLING_EMAIL, NOTES, COMMENT])
			expect(formatData(found?.data)).not.toContain(secret);
		expect(await findPlan(intern, "nei takk")).toEqual([]);
	});

	it("finds nothing for an unknown company and says when more match than it shows", async () => {
		const { t, leader, semesterId } = await setupPlan();
		for (let count = 0; count < 5; count++) await insertApplication(t, semesterId);
		expect(await findPlan(leader, "ukjent")).toEqual([]);
		const found = await findPlan(leader, "fjordkode");
		expect(found).toHaveLength(5);
		expect(found[0]?.data).toMatchObject({ totalApplications: 6 });
	});

	it("hides a replaced offer and a deleted application", async () => {
		const { t, leader, application } = await setupApplications();
		await t.run(async (ctx) => {
			for (const offer of await ctx.db.query("companyApplicationOffers").collect())
				await ctx.db.patch(offer._id, { status: "superseded" });
		});
		const readFirst = async () => readData((await findPlan(leader))[0]).applications[0];
		expect((await readFirst()).offer).toBeUndefined();
		await leader.runAction("applications.archive", { company: "fjordkode" });
		await leader.runAction("applications.remove", { company: "fjordkode" });
		expect(await runLive(t, (ctx) => ctx.db.get(application._id))).toBeNull();
		expect((await readFirst()).company).toBe("DNB BANK ASA");
	});

	it("refuses students", async () => {
		const { t, semesterId } = await setupApplications();
		const { externalId } = await insertUser(t, "student@example.test");
		const student = t.withIdentity({ subject: externalId });
		const { list, search } = internal.assistant.applicationSearch;
		for (const call of [
			student.query(list, { semesterId }),
			student.query(search, { semesterId, company: "fjordkode", isChannel: false }),
		])
			expect(await getRefusalMessage(call)).toContain("Unauthorized");
	});
});

describe("answers about applications", () => {
	it.each([
		["a planner", true],
		["an internal", false],
	])("can be reported to the admins only without restricted content: %s", async (_, isPlanner) => {
		const { leader, intern } = await setupApplications();
		const { caller } = isPlanner ? leader : intern;
		for (const isChannel of [false, true]) {
			const { getToolResults } = stubFakeModel(
				[{ name: "get_semester_plan", args: spring }],
				"To bedrifter har svart [1].",
			);
			const { conversationId, answer } = await caller.action(api.assistant.chat.ask, {
				question: "Hvem har søkt?",
				questionId: crypto.randomUUID(),
				isChannel,
			});
			expect(getToolResults()[0]).toContain("FJORDKODE AS");
			expect(answer.sources[0]?.title).toBe("Semesterplan våren 2027");
			const [report] = await caller.query(api.assistant.reports.listByConversation, {
				conversationId,
			});
			expect(report?.isReportable).toBe(!isPlanner);
		}
	});
});
