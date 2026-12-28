import { expect, it } from "vitest";
import { toJobListingMutationArgs } from "./to-job-listing-mutation-args";

const values = {
	title: "Sommerjobb",
	teaser: "Kort tekst",
	description: "<p>Lang tekst</p>",
	deadline: new Date("2030-01-01T12:00:00Z"),
	type: "Sommerjobb",
	company: { id: "company", name: "Eksempel AS" },
	contacts: [
		{ id: "contact", name: "Kari", email: "kari@example.no", phone: undefined },
		{ name: "Ola", phone: "+47 400 00 000" },
	],
	applicationUrl: "",
};

it.each([true, false])("maps form values to a listing (published: %s)", (published) => {
	expect(toJobListingMutationArgs(values, published)).toEqual({
		title: "Sommerjobb",
		teaser: "Kort tekst",
		description: "<p>Lang tekst</p>",
		deadline: Date.UTC(2030, 0, 1, 12),
		type: "Sommerjobb",
		company: "company",
		contacts: [
			{ contactId: "contact", name: "Kari", email: "kari@example.no" },
			{ name: "Ola", phone: "+47 400 00 000" },
		],
		applicationUrl: "",
		published,
	});
});
