import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setupMember } from "../../../test/assistant";
import { endUndoWindow, getRefusalMessage, runLive, setup } from "../../../test/fixtures";

const TODAY = "2026-12-29T10:00:00Z";
const listing = {
	title: "Sommerjobb som utvikler",
	company: "testbedrift",
	type: "sommerjobb",
	deadline: "2027-02-01",
	teaser: "Bli med oss i sommer.",
	description: "## Om jobben\n\nDu lager **ekte** ting. <script>x</script>",
	applicationUrl: "https://example.test/jobb",
	contactName: "Ada Eksempel",
	contactEmail: "ada@example.test",
};

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(TODAY);
});
afterEach(() => vi.useRealTimers());

async function setupListing() {
	const { t, companyId } = await setup();
	const intern = await setupMember(t);
	const listListings = () => runLive(t, (ctx) => ctx.db.query("jobListings").collect());
	return { t, companyId, intern, listListings };
}

describe("creating a listing", () => {
	it("saves a draft that nobody sees before it is confirmed", async () => {
		const { companyId, intern, listListings } = await setupListing();
		const id = await intern.createProposal("jobListings.create", listing);
		expect(await listListings()).toEqual([]);
		expect((await intern.get(id))?.card).toMatchObject({
			title: "Nytt utkast til stillingsannonse for Testbedrift",
			path: "/job-listings",
		});
		await intern.confirm(id);
		const [savedListing] = await listListings();
		expect(savedListing).toMatchObject({
			title: listing.title,
			company: companyId,
			type: "Sommerjobb",
			published: false,
			deadline: Date.parse("2027-02-01T22:59:00Z"),
		});
		expect(savedListing?.description).toContain("<strong>ekte</strong>");
		expect(savedListing?.description).not.toContain("<script>");
	});

	it("publishes only when asked, and says so", async () => {
		const { intern, listListings } = await setupListing();
		const { card } = await intern.runAction("jobListings.create", {
			...listing,
			isPublished: true,
		});
		expect(card?.title).toBe("Publiser ny stillingsannonse for Testbedrift");
		expect(await listListings()).toMatchObject([{ published: true }]);
	});

	it.each([
		["an unknown company", { company: "Ukjent AS" }, "Fant ikke bedriften"],
		["an unknown type", { type: "Dugnad" }, "Ansettelsesformen må være"],
		["a deadline that has passed", { deadline: "2026-12-01" }, "har passert"],
		["an unsafe link", { applicationUrl: "javascript:alert(1)" }, "applicationUrl"],
		["a contact without email or phone", { contactEmail: "" }, "e-post eller telefon"],
		["an empty title", { title: "  " }, "title"],
	])("refuses %s", async (_, change, problem) => {
		const { intern, listListings } = await setupListing();
		expect(await intern.getProblem("jobListings.create", { ...listing, ...change })).toContain(
			problem,
		);
		expect(await listListings()).toEqual([]);
	});
});

describe("changing a listing", () => {
	it("keeps what was not mentioned", async () => {
		const { intern, listListings } = await setupListing();
		await intern.runAction("jobListings.create", listing);
		const [originalListing] = await listListings();
		const { card } = await intern.runAction("jobListings.update", {
			listing: "sommerjobb",
			deadline: "2027-03-01",
		});
		expect(card?.changes).toEqual([
			{
				label: "Søknadsfrist",
				from: "mandag 1. februar 2027",
				to: "mandag 1. mars 2027",
			},
		]);
		expect(await listListings()).toMatchObject([
			{
				title: originalListing?.title,
				description: originalListing?.description,
				published: false,
				deadline: Date.parse("2027-03-01T22:59:00Z"),
			},
		]);
	});

	it("changes one detail of the contact and keeps the rest", async () => {
		const { t, intern } = await setupListing();
		await intern.runAction("jobListings.create", listing);
		const { card } = await intern.runAction("jobListings.update", {
			listing: "sommerjobb",
			contactPhone: "+4741234567",
		});
		expect(card?.changes.map(({ label }) => label)).toEqual(["Kontaktperson"]);
		const contacts = await runLive(t, (ctx) => ctx.db.query("companyContacts").collect());
		expect(contacts).toMatchObject([
			{ name: listing.contactName, email: listing.contactEmail, phone: "+4741234567" },
		]);
	});

	describe("when two contacts have the same name", () => {
		async function setupNamesakes() {
			const scenario = await setupListing();
			const { t, companyId, intern } = scenario;
			await intern.runAction("jobListings.create", { ...listing, contactPhone: "+4711111111" });
			await t.run((ctx) =>
				ctx.db.insert("companyContacts", {
					companyId,
					name: listing.contactName,
					email: "ada.to@example.test",
					phone: "+4722222222",
				}),
			);
			const listPhones = async () =>
				(await runLive(t, (ctx) => ctx.db.query("companyContacts").collect())).map(
					({ email, phone }) => [email, phone],
				);
			return { ...scenario, listPhones };
		}

		it("changes the one the listing has", async () => {
			const { intern, listPhones } = await setupNamesakes();
			await intern.runAction("jobListings.update", {
				listing: "sommerjobb",
				contactPhone: "+4733333333",
			});
			expect(await listPhones()).toEqual([
				[listing.contactEmail, "+4733333333"],
				["ada.to@example.test", "+4722222222"],
			]);
		});

		it("keeps the phone number of the one with the given email", async () => {
			const { intern, listPhones } = await setupNamesakes();
			await intern.runAction("jobListings.update", {
				listing: "sommerjobb",
				contactName: listing.contactName,
				contactEmail: "ada.to@example.test",
			});
			expect(await listPhones()).toEqual([
				[listing.contactEmail, "+4711111111"],
				["ada.to@example.test", "+4722222222"],
			]);
		});

		it("asks which one on a new listing", async () => {
			const { intern } = await setupNamesakes();
			expect(
				await intern.getProblem("jobListings.create", { ...listing, contactEmail: "" }),
			).toContain("Flere kontaktpersoner");
		});
	});

	it("shows a change in formatting only", async () => {
		const { intern, listListings } = await setupListing();
		await intern.runAction("jobListings.create", { ...listing, description: "Du lager ting." });
		const { card } = await intern.runAction("jobListings.update", {
			listing: "sommerjobb",
			description: "Du **lager** ting.",
		});
		expect(card?.changes).toMatchObject([{ to: "Du **lager** ting." }]);
		expect((await listListings())[0]?.description).toContain("<strong>lager</strong>");
	});

	it("publishes, and refuses to do it twice", async () => {
		const { intern, listListings } = await setupListing();
		await intern.runAction("jobListings.create", listing);
		const input = { listing: "Testbedrift", isPublished: true };
		await intern.runAction("jobListings.setPublished", input);
		expect(await listListings()).toMatchObject([{ published: true }]);
		expect(await intern.getProblem("jobListings.setPublished", input)).toContain("allerede");
	});

	it("asks which one when several match", async () => {
		const { intern } = await setupListing();
		await intern.runAction("jobListings.create", listing);
		await intern.runAction("jobListings.create", {
			...listing,
			title: "Fast jobb",
			deadline: "2027-04-01",
		});
		expect(await intern.getProblem("jobListings.remove", { listing: "Testbedrift" })).toContain(
			"Fast jobb, Testbedrift, frist 2027-04-01",
		);
		expect(
			await intern.getProblem("jobListings.remove", {
				listing: "Testbedrift",
				listingDeadline: "2027-04-01",
			}),
		).toBeNull();
	});
});

describe("finding a listing", () => {
	it("takes the exact title before a longer one", async () => {
		const { intern, listListings } = await setupListing();
		await intern.runAction("jobListings.create", listing);
		await intern.runAction("jobListings.create", { ...listing, title: `${listing.title} i Oslo` });
		await intern.runAction("jobListings.remove", { listing: "sommerjobb som utvikler" });
		expect((await listListings()).map(({ title }) => title)).toEqual([`${listing.title} i Oslo`]);
	});
});

describe("deleting a listing", () => {
	it("can be undone once, and then done again", async () => {
		const { intern, listListings } = await setupListing();
		await intern.runAction("jobListings.create", listing);
		const { proposalId } = await intern.runAction("jobListings.remove", { listing: "sommer" });
		expect(await listListings()).toEqual([]);
		expect((await intern.get(proposalId))?.undoDeadline).toBeGreaterThan(Date.now());

		await intern.undo(proposalId);
		expect(await listListings()).toHaveLength(1);
		expect(await intern.get(proposalId)).toMatchObject({ status: "open" });
		await intern.undo(proposalId);
		await intern.confirm(proposalId);
		expect(await listListings()).toEqual([]);
	});

	it("stays deleted when it is undone by someone else", async () => {
		const { t, intern, listListings } = await setupListing();
		const colleague = await setupMember(t, { firstName: "Ola" });
		await intern.runAction("jobListings.create", listing);
		const { proposalId } = await intern.runAction("jobListings.remove", { listing: "sommer" });
		expect(await getRefusalMessage(colleague.undo(proposalId))).toContain("slettet");
		expect(await listListings()).toEqual([]);
	});

	it("cannot be undone when the time is out", async () => {
		const { t, intern, listListings } = await setupListing();
		await intern.runAction("jobListings.create", listing);
		const { proposalId } = await intern.runAction("jobListings.remove", { listing: "sommer" });
		await endUndoWindow(t);
		expect(await getRefusalMessage(intern.undo(proposalId))).toContain("angre");
		expect(await listListings()).toEqual([]);
		expect(await intern.get(proposalId)).toMatchObject({ status: "done" });
	});
});
