import { tool } from "ai";
import type { ObjectType } from "convex/values";
import { z } from "zod";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../functions";
import { getBifrostOrigin } from "../lib/origins";
import type { Entry } from "./library";
import { LOOKUPS } from "./lookups";
import { type Found, formatData } from "./lookups/define";
import type { progressFields } from "./schema";
import { AREA_KEYS, AREAS } from "./scope";
import type { SourceList } from "./sources";
import { loadTraffic } from "./traffic";
import { searchWeb } from "./web";

const MAX_WEB_SEARCHES = 3;
const NO_MORE_SEARCHES = "Du kan ikke søke mer på nettet. Svar med det du har funnet.";

const areaNames = AREA_KEYS.map((key) => `${key} = ${AREAS[key]}`).join(", ");
const areaHelp = `Avgrens til ett område: ${areaNames}.`;

type Progress = ObjectType<typeof progressFields>;
export type Report = (progress: Progress) => Promise<unknown>;

const area = z.enum(AREA_KEYS).optional().describe(areaHelp);

const getDriveId = (link: string) => /(?:\/d\/|[?&]id=)([\w-]+)/.exec(link)?.[1];

const toEntry = ({ title, path, data }: Found): Entry => ({
	key: `${path} ${title}`,
	title,
	url: new URL(path, getBifrostOrigin()).href,
	detail: "Bifrost, oppdatert nå",
	text: formatData(data),
});

export function createTools(ctx: ActionCtx, sources: SourceList, report: Report) {
	let webSearches = 0;

	function createTool<Input>(
		step: Progress["step"],
		description: string,
		inputSchema: z.ZodType<Input>,
		find: (input: Input) => Promise<Entry | Entry[] | string | null>,
	) {
		return tool({
			description,
			inputSchema,
			execute: async (input) => {
				try {
					await report({ step });
					const result = await find(input);
					if (typeof result === "string") return result;
					const found = [result ?? []].flat();
					if (step === "reading" && found[0]) await report({ step, title: found[0].title });
					return found.map((entry) => sources.show(entry)).join("\n\n") || "Fant ingenting.";
				} catch (error) {
					console.error("A lookup for the assistant failed", error);
					return "Oppslaget feilet. Si at akkurat dette ikke kunne hentes nå.";
				}
			},
		});
	}

	const fromBifrost = Object.entries(LOOKUPS).map(([name, { description, input, find }]) => [
		name,
		createTool("checking", description, input, async (args) =>
			[await find(ctx, args)].flat().map(toEntry),
		),
	]);

	return {
		...Object.fromEntries(fromBifrost),
		search_documents: createTool(
			"searching",
			"Søk i dokumentene og ressursene. Søket finner bare eksakte ord, så gi flere korte søk med synonymer, forkortelser og bøyninger, for eksempel bedpres og bedriftspresentasjon. Regnskap, budsjett, overskudd per år, semesterplaner med ansvarlige og kontaktpersoner i bedriftene, medieplanen og oversikten over hvilke bedrifter som har svart ligger også her. Gir utdrag, ikke hele dokumenter.",
			z.object({ queries: z.array(z.string().min(1).max(200)).min(1).max(4), area }),
			(input) => ctx.runQuery(internal.assistant.library.search, input),
		),
		list_documents: createTool(
			"searching",
			"List titler med dato, nyeste først. Bruk den for spørsmål om det siste eller nyeste, eller for å se alt i et område. Uten område får du ressursene i Bifrost.",
			z.object({ area }),
			(input) => ctx.runQuery(internal.assistant.library.list, input),
		),
		read_document: createTool(
			"reading",
			"Les hele teksten i et dokument. Oppgi enten tallet fra et søk eller en liste, eller en lenke til Google Drive som står i et dokument.",
			z.object({
				number: z.number().int().optional().describe("Tallet i klammer foran tittelen."),
				link: z.string().max(500).optional().describe("Hele adressen til dokumentet."),
			}),
			async ({ number = 0, link }) => {
				const key = link ? getDriveId(link) : sources.get(number)?.key;
				return key ? await ctx.runQuery(internal.assistant.library.read, { key }) : null;
			},
		),
		get_web_traffic: createTool(
			"checking",
			"Hent besøkstall for ifinavet.no, Bifrost og Hugin fra PostHog: utvikling per måned det siste året, mest besøkte sider og hvor besøkene kommer fra.",
			z.object({
				days: z.number().int().min(1).max(365).describe("Antall dager bakover, vanligvis 30."),
			}),
			({ days }) => loadTraffic(days),
		),
		search_web: createTool(
			"browsing",
			"Søk på nettet etter offentlig informasjon om noe utenfor Navet, for eksempel hva en bedrift driver med, nyheter om den eller stillinger den lyser ut. Søketeksten sendes ut av Navet. Ta derfor aldri med navn på personer, e-postadresser, telefonnumre eller noe som bare står i dokumentene eller i Bifrost. Navn på bedrifter er greit.",
			z.object({ query: z.string().min(1).max(200) }),
			async ({ query }) =>
				++webSearches > MAX_WEB_SEARCHES ? NO_MORE_SEARCHES : await searchWeb(query),
		),
	};
}
