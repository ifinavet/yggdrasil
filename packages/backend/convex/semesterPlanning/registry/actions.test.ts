import { afterEach, describe, expect, it, vi } from "vitest";
import { getRefusalMessage, setup } from "../../../test/fixtures";
import { buildBrregUnit, stubRegistries, VALID_ORG_NUMBER } from "../../../test/registryFetch";
import { api } from "../../_generated/api";

const actions = api.semesterPlanning.registry.actions;

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("searchCompanies", () => {
	it("returns name hits with city, and flags companies that cannot apply", async () => {
		const { t } = await setup();
		stubRegistries({
			searchHits: [
				buildBrregUnit(),
				buildBrregUnit({
					organisasjonsnummer: "933440710",
					navn: "FJORDKODE BERGEN AS",
					forretningsadresse: { poststed: "BERGEN" },
					konkurs: true,
				}),
				buildBrregUnit({
					organisasjonsnummer: "918204557",
					navn: "FJORDKODE VEST AS",
					underAvvikling: true,
				}),
			],
		});

		const hits = await t.action(actions.searchCompanies, { query: "fjordkode" });

		expect(hits).toEqual([
			{
				orgNumber: VALID_ORG_NUMBER,
				name: "FJORDKODE AS",
				organizationForm: "Aksjeselskap",
				city: "OSLO",
			},
			{
				orgNumber: "933440710",
				name: "FJORDKODE BERGEN AS",
				organizationForm: "Aksjeselskap",
				city: "BERGEN",
				blockedReason: "bankrupt",
			},
			{
				orgNumber: "918204557",
				name: "FJORDKODE VEST AS",
				organizationForm: "Aksjeselskap",
				city: "OSLO",
				blockedReason: "liquidation",
			},
		]);
	});

	it.each(["fjordkode", VALID_ORG_NUMBER])("names the registered company for %s", async (query) => {
		const { t, companyId } = await setup();
		await t.run((ctx) => ctx.db.patch(companyId, { orgNumber: Number(VALID_ORG_NUMBER) }));
		stubRegistries({ searchHits: [buildBrregUnit()] });

		const [hit] = await t.action(actions.searchCompanies, { query });

		expect(hit?.company).toEqual({
			_id: companyId,
			name: "Testbedrift",
			orgNumber: Number(VALID_ORG_NUMBER),
		});
	});

	it("looks up an organization number directly, also with spaces", async () => {
		const { t } = await setup();
		const calls = stubRegistries();

		const hits = await t.action(actions.searchCompanies, { query: "982 463 718" });

		expect(hits.map((hit) => hit.orgNumber)).toEqual([VALID_ORG_NUMBER]);
		expect(calls).toEqual([
			`https://data.brreg.no/enhetsregisteret/api/enheter/${VALID_ORG_NUMBER}`,
		]);
	});

	it("shows a deleted company as blocked", async () => {
		const { t } = await setup();
		stubRegistries({
			unitStatus: 410,
			unit: {
				organisasjonsnummer: VALID_ORG_NUMBER,
				navn: "FJORDKODE AS",
				slettedato: "2024-01-01",
			},
		});

		const hits = await t.action(actions.searchCompanies, { query: VALID_ORG_NUMBER });

		expect(hits[0]?.blockedReason).toBe("deleted");
	});

	it("returns nothing for an unknown or invalid organization number", async () => {
		const { t } = await setup();
		const calls = stubRegistries({ unitStatus: 404, unit: {} });

		expect(await t.action(actions.searchCompanies, { query: VALID_ORG_NUMBER })).toEqual([]);
		expect(await t.action(actions.searchCompanies, { query: "982463719" })).toEqual([]);
		expect(calls).toHaveLength(1);
	});

	it("says «try again» when brreg is down", async () => {
		const { t } = await setup();
		stubRegistries({ isBrregDown: true });

		const message = await getRefusalMessage(
			t.action(actions.searchCompanies, { query: "fjordkode" }),
		);
		expect(message).toBe(
			"Vi får ikke kontakt med Brønnøysundregistrene akkurat nå. Prøv igjen om litt.",
		);
	});

	it("refuses a query that is too short", async () => {
		const { t } = await setup();
		stubRegistries();

		expect(await getRefusalMessage(t.action(actions.searchCompanies, { query: " f " }))).toBe(
			"Skriv minst to tegn.",
		);
	});
});
