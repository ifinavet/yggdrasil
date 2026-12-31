import { vi } from "vitest";

type Unit = Record<string, unknown>;

export const VALID_ORG_NUMBER = "982463718";

export function buildBrregUnit(overrides: Unit = {}): Unit {
	return {
		organisasjonsnummer: VALID_ORG_NUMBER,
		navn: "FJORDKODE AS",
		organisasjonsform: { kode: "AS", beskrivelse: "Aksjeselskap" },
		forretningsadresse: {
			adresse: ["Storgata 12"],
			postnummer: "0155",
			poststed: "OSLO",
			landkode: "NO",
		},
		naeringskode1: { kode: "62.100", beskrivelse: "Programmeringstjenester" },
		hjemmeside: "www.fjordkode.no",
		antallAnsatte: 48,
		konkurs: false,
		underAvvikling: false,
		underTvangsavviklingEllerTvangsopplosning: false,
		...overrides,
	};
}

export type RegistryStubs = {
	unit?: Unit;
	unitStatus?: number;
	searchHits?: Unit[];
	isBrregDown?: boolean;
};

function buildBrregResponse(
	url: string,
	{ unit, unitStatus, searchHits, isBrregDown }: Required<RegistryStubs>,
): Response {
	if (isBrregDown) throw new TypeError("fetch failed");
	if (!url.includes("?")) return Response.json(unit, { status: unitStatus });
	return Response.json(searchHits.length ? { _embedded: { enheter: searchHits } } : { page: {} });
}

export function stubRegistries({
	unit = buildBrregUnit(),
	unitStatus = 200,
	searchHits = [],
	isBrregDown = false,
}: RegistryStubs = {}): string[] {
	const calls: string[] = [];

	vi.stubGlobal(
		"fetch",
		vi.fn(async (input: string | URL | Request) => {
			const url = input instanceof Request ? input.url : String(input);
			calls.push(url);

			if (url.startsWith("https://data.brreg.no/")) {
				return await Promise.resolve(
					buildBrregResponse(url, { unit, unitStatus, searchHits, isBrregDown }),
				);
			}
			throw new Error(`Unexpected fetch in test: ${url}`);
		}),
	);

	return calls;
}
