import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { type ApplicationOverrides, insertApplication, runLive } from "../../../test/fixtures";
import { PLAN_DATE, setupPlan } from "../../../test/semesterPlan";

const SECOND_DATE = "2027-02-16";
const spring = { year: 2027, term: "spring" };
const ASSIGN = "applications.assignDates";
const CREATE = "applications.createOffers";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime("2026-12-29T10:00:00Z");
});
afterEach(() => vi.useRealTimers());

async function setupTwo(overrides: ApplicationOverrides = {}) {
	const plan = await setupPlan();
	const { t, semesterId } = plan;
	const { registry } = await plan.getApplication();
	const insertNamed = (name: string, fields: ApplicationOverrides = {}) =>
		insertApplication(t, semesterId, {
			orgNumber: "923609016",
			registry: { ...registry, name },
			...fields,
		});
	await insertNamed("BYGG: OG DATA AS", overrides);
	const listStates = async () => {
		const rows = await runLive(t, (ctx) => ctx.db.query("companyApplications").collect());
		return Object.fromEntries(
			rows.map(({ registry: { name }, status, assignedDate }) => [name, [status, assignedDate]]),
		);
	};
	const countOffers = async () =>
		(await runLive(t, (ctx) => ctx.db.query("companyApplicationOffers").collect())).length;
	return { ...plan, insertNamed, listStates, countOffers };
}

const bothDates = `FJORDKODE AS: ${PLAN_DATE}\n\nbygg: og data as: ${SECOND_DATE}\n`;

describe("dates for several applications", () => {
	it("are shown on one card and saved together", async () => {
		const { leader, listStates } = await setupTwo({ availableDates: [PLAN_DATE] });
		const { card } = await leader.runAction(ASSIGN, { ...spring, dates: bothDates });
		expect(card).toEqual({
			title: "Gi dato til 2 søknader våren 2027",
			path: "/semesterplan",
			changes: [
				{ label: "FJORDKODE AS", to: "tirsdag 9. februar 2027" },
				{
					label: "BYGG: OG DATA AS",
					to: "tirsdag 16. februar 2027\nBedriften har ikke sagt at datoen passer",
				},
			],
		});
		expect(await listStates()).toEqual({
			"FJORDKODE AS": ["applied", PLAN_DATE],
			"BYGG: OG DATA AS": ["applied", SECOND_DATE],
		});
		expect(await leader.getProblem(ASSIGN, { ...spring, dates: bothDates })).toContain("allerede");
	});

	it("can be swapped, and the card says which offers stop working", async () => {
		const { leader, listStates } = await setupTwo();
		await leader.runAction(ASSIGN, { ...spring, dates: bothDates });
		await leader.runAction("applications.createOffer", { company: "fjordkode" });
		const { card } = await leader.runAction(ASSIGN, {
			...spring,
			dates: `Fjordkode: ${SECOND_DATE}\nBygg: ${PLAN_DATE}`,
		});
		expect(card?.changes[0]).toEqual({
			label: "FJORDKODE AS",
			from: "tirsdag 9. februar 2027",
			to: "tirsdag 16. februar 2027\nStatus blir «Søkt»\nLenken bedriften har fått, slutter å virke for godt",
		});
		expect(await listStates()).toEqual({
			"FJORDKODE AS": ["applied", SECOND_DATE],
			"BYGG: OG DATA AS": ["applied", PLAN_DATE],
		});
	});

	it.each([
		["an unknown company", `Ukjent AS: ${PLAN_DATE}`, "Ukjent AS: 2027-02-09: Fant ikke søknaden"],
		["an impossible date", "Bygg: 2027-02-30", "ÅÅÅÅ-MM-DD"],
		["a line without a date", "Bygg", "ÅÅÅÅ-MM-DD"],
		["a line without a company", PLAN_DATE, "ÅÅÅÅ-MM-DD"],
		["an empty company", `: ${PLAN_DATE}`, "ÅÅÅÅ-MM-DD"],
		["a date outside the semester", "Bygg: 2027-02-10", "BYGG: OG DATA AS: Datoen finnes ikke"],
		["the same company twice", `Bygg: ${PLAN_DATE}\nBygg: ${SECOND_DATE}`, "to ganger"],
		[
			"the same date twice",
			`Bygg: ${PLAN_DATE}\nFjordkode: ${PLAN_DATE}`,
			"allerede gitt til BYGG",
		],
	])("are refused with %s, and nothing is saved", async (_, dates, problem) => {
		const { leader, listStates } = await setupTwo();
		expect(await leader.getProblem(ASSIGN, { ...spring, dates })).toContain(problem);
		expect(await listStates()).toEqual({
			"FJORDKODE AS": ["applied", undefined],
			"BYGG: OG DATA AS": ["applied", undefined],
		});
	});

	it("tell two applications from the same company apart", async () => {
		const { leader, getApplication, insertNamed, listStates } = await setupTwo();
		const first = await getApplication();
		const submittedAt = Date.parse("2026-12-01T09:30:00Z");
		const secondId = await insertNamed("FJORDKODE AS", { submittedAt });
		const problem = await leader.getProblem(ASSIGN, {
			...spring,
			dates: `Fjordkode: ${PLAN_DATE}`,
		});
		expect(problem).toContain("søkte tirsdag 1. desember kl. 10:30");
		expect(problem).toContain(first._id);
		expect(problem).toContain(secondId);

		const { card } = await leader.runAction(ASSIGN, {
			...spring,
			dates: `${secondId}: ${PLAN_DATE}`,
		});
		expect(card?.changes[0]?.label).toBe("FJORDKODE AS, søkte tirsdag 1. desember kl. 10:30");
		expect((await getApplication()).assignedDate).toBeUndefined();
		expect((await listStates())["BYGG: OG DATA AS"]).toEqual(["applied", undefined]);

		await leader.runAction("applications.assignDate", {
			company: "Fjordkode",
			applicationId: first._id,
			date: SECOND_DATE,
		});
		expect((await getApplication()).assignedDate).toBe(SECOND_DATE);
	});

	it("find a company by the name it has in Bifrost", async () => {
		const { t, companyId, leader, insertNamed, listStates } = await setupTwo();
		await t.run((ctx) => ctx.db.patch(companyId, { name: "Nordlys" }));
		await insertNamed("NL HOLDING AS", { companyId });
		await leader.runAction(ASSIGN, { ...spring, dates: `Nordlys: ${PLAN_DATE}` });
		expect((await listStates())["NL HOLDING AS"]).toEqual(["applied", PLAN_DATE]);
	});

	it("names every line that is wrong", async () => {
		const { leader } = await setupTwo();
		const problem = await leader.getProblem(ASSIGN, {
			...spring,
			dates: `Ukjent AS: ${PLAN_DATE}\nBygg: i morgen`,
		});
		expect(problem?.split("\n")).toHaveLength(2);
	});

	it("never move a company that has said yes, and leave a taken date alone", async () => {
		const { leader } = await setupTwo({ status: "confirmed", assignedDate: SECOND_DATE });
		const getProblem = (dates: string) => leader.getProblem(ASSIGN, { ...spring, dates });
		expect(await getProblem(`Bygg: ${PLAN_DATE}`)).toContain("takket ja");
		expect(await getProblem(`Fjordkode: ${SECOND_DATE}`)).toContain("allerede gitt til BYGG");
	});

	it("ask for a new look when a date changed after the card was made", async () => {
		const { leader, listStates } = await setupTwo();
		const id = await leader.createProposal(ASSIGN, { ...spring, dates: bothDates });
		await leader.runAction("applications.assignDate", { company: "Bygg", date: PLAN_DATE });
		await leader.confirm(id);
		expect(await leader.get(id)).toMatchObject({ status: "open", isOutdated: true });
		expect((await listStates())["FJORDKODE AS"]).toEqual(["applied", undefined]);
	});
});

describe("offers to everyone with a date", () => {
	it("are made for those that wait, and the card names those without a date", async () => {
		const { leader, insertNamed, listStates, countOffers } = await setupTwo();
		await insertNamed("UTEN DATO AS");
		await insertNamed("NEI TAKK AS", { status: "rejected", assignedDate: "2027-03-02" });
		await leader.runAction(ASSIGN, { ...spring, dates: bothDates });
		const { card } = await leader.runAction(CREATE, spring);
		expect(card).toEqual({
			title: "Lag tilbud til 2 søknader våren 2027",
			path: "/semesterplan",
			changes: [
				{ label: "FJORDKODE AS", to: "tirsdag 9. februar 2027" },
				{ label: "BYGG: OG DATA AS", to: "tirsdag 16. februar 2027" },
				{ label: "Får ikke tilbud fordi de mangler dato", to: "UTEN DATO AS" },
				{ label: "Etterpå", to: "Kopier lenken på hver søknad og send den til bedriften selv" },
			],
		});
		expect(await listStates()).toEqual({
			"FJORDKODE AS": ["offer_sent", PLAN_DATE],
			"BYGG: OG DATA AS": ["offer_sent", SECOND_DATE],
			"UTEN DATO AS": ["applied", undefined],
			"NEI TAKK AS": ["rejected", "2027-03-02"],
		});
		expect(await countOffers()).toBe(2);
		expect(await leader.getProblem(CREATE, spring)).toContain("Ingen søknader venter på tilbud");
	});

	it("are all refused when the semester is closed", async () => {
		const { t, leader, semesterId, countOffers } = await setupTwo({ assignedDate: PLAN_DATE });
		await t.run((ctx) => ctx.db.patch(semesterId, { status: "closed" }));
		expect(await leader.getProblem(CREATE, spring)).toContain("BYGG: OG DATA AS: Semesteret");
		expect(await countOffers()).toBe(0);
	});
});

it("is only for those who can plan the semester", async () => {
	const { t } = await setupTwo();
	const intern = await setupMember(t, { firstName: "Ola" });
	expect(await intern.getProblem(ASSIGN, { ...spring, dates: bothDates })).toContain(
		"ikke tilgang",
	);
	expect(await intern.getProblem(CREATE, spring)).toContain("ikke tilgang");
});
