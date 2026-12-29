import { FIRST_INSIGHT_SEMESTER } from "@workspace/shared/insight";
import { EVENT_SEMESTERS } from "@workspace/shared/time";
import { tool } from "ai";
import type { ObjectType } from "convex/values";
import { z } from "zod";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../functions";
import {
	loadCompanies,
	loadCompany,
	loadEvents,
	loadFeedback,
	loadJobListings,
	loadOrganization,
	loadProducts,
	loadSemesterPlan,
	loadStatistics,
} from "./bifrost";
import type { Entry } from "./library";
import type { progressFields } from "./schema";
import { AREA_KEYS, AREAS } from "./scope";
import type { SourceList } from "./sources";
import { loadTraffic } from "./traffic";
import { searchWeb } from "./web";

const MAX_WEB_SEARCHES = 3;
const NO_MORE_SEARCHES = "Du kan ikke søke mer på nettet. Svar med det du har funnet.";

const areaHelp = `Avgrens til ett område: ${AREA_KEYS.map((key) => `${key} = ${AREAS[key]}`).join(", ")}.`;

type Progress = ObjectType<typeof progressFields>;
export type Report = (progress: Progress) => Promise<unknown>;

const area = z.enum(AREA_KEYS).optional().describe(areaHelp);
const semester = z.object({
	semester: z.enum(EVENT_SEMESTERS),
	year: z.number().int().min(2000).max(2100),
});
const nothing = z.object({});

const driveIdIn = (link: string) => /(?:\/d\/|[?&]id=)([\w-]+)/.exec(link)?.[1];

export function assistantTools(ctx: ActionCtx, sources: SourceList, report: Report) {
	let webSearches = 0;

	function lookup<Input>(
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

	return {
		search_documents: lookup(
			"searching",
			"Søk i dokumentene og ressursene. Søket finner bare eksakte ord, så gi flere korte søk med synonymer, forkortelser og bøyninger, for eksempel bedpres og bedriftspresentasjon. Regnskap, budsjett, overskudd per år, semesterplaner med ansvarlige og kontaktpersoner i bedriftene, medieplanen og oversikten over hvilke bedrifter som har svart ligger også her. Gir utdrag, ikke hele dokumenter.",
			z.object({ queries: z.array(z.string().min(1).max(200)).min(1).max(4), area }),
			(input) => ctx.runQuery(internal.assistant.library.search, input),
		),
		list_documents: lookup(
			"searching",
			"List titler med dato, nyeste først. Bruk den for spørsmål om det siste eller nyeste, eller for å se alt i et område. Uten område får du ressursene i Bifrost.",
			z.object({ area }),
			(input) => ctx.runQuery(internal.assistant.library.list, input),
		),
		read_document: lookup(
			"reading",
			"Les hele teksten i et dokument. Oppgi enten tallet fra et søk eller en liste, eller en lenke til Google Drive som står i et dokument.",
			z.object({
				number: z.number().int().optional().describe("Tallet i klammer foran tittelen."),
				link: z.string().max(500).optional().describe("Hele adressen til dokumentet."),
			}),
			async ({ number = 0, link }) => {
				const key = link ? driveIdIn(link) : sources.get(number)?.key;
				return key ? await ctx.runQuery(internal.assistant.library.read, { key }) : null;
			},
		),
		get_organization: lookup(
			"checking",
			"Hent hvor mange interne Navet har nå, hvem som har hvilket verv i styret, og gruppene med antall interne i hver.",
			nothing,
			() => loadOrganization(ctx),
		),
		get_products: lookup(
			"checking",
			"Hent gjeldende produkter og priser for bedrifter.",
			nothing,
			() => loadProducts(ctx),
		),
		get_events: lookup(
			"checking",
			"Hent arrangementene i ett semester, også tidligere og kommende, med sted, hovedansvarlig, når påmeldingen åpner, og antall påmeldte, plasser og venteliste.",
			semester,
			(input) => loadEvents(ctx, input),
		),
		get_statistics: lookup(
			"checking",
			`Hent tall per semester siden ${FIRST_INSIGHT_SEMESTER.semester}en ${FIRST_INSIGHT_SEMESTER.year}: arrangementer, påmeldte, oppmøte, ulike studenter, vurderinger, prikker, søkere til Navet, salg per produkt, og hva som er avtalt for neste semester.`,
			nothing,
			() => loadStatistics(ctx),
		),
		get_companies: lookup(
			"checking",
			"Hent bedriftene Navet har hatt med å gjøre. Med navn får du også arrangementene og stillingsannonsene til bedriften, uten navn får du alle for å sammenligne.",
			z.object({ name: z.string().min(1).max(100).optional().describe("Navnet på én bedrift.") }),
			({ name }) => (name ? loadCompany(ctx, name) : loadCompanies(ctx)),
		),
		get_event_feedback: lookup(
			"checking",
			"Hent hva studentene svarte i tilbakemeldingene på et arrangement, som antall per svar.",
			semester.extend({
				about: z.string().min(1).max(100).describe("Ord fra tittelen, eller bedriftens navn."),
			}),
			(input) => loadFeedback(ctx, input),
		),
		get_job_listings: lookup(
			"checking",
			"Hent de nyeste stillingsannonsene, med bedrift, type og søknadsfrist.",
			nothing,
			() => loadJobListings(ctx),
		),
		get_semester_plan: lookup(
			"checking",
			"Hent semesterplanen for ett semester: søknadsfristen for bedrifter, åpne og stengte datoer, og arrangementene i planen.",
			semester,
			(input) => loadSemesterPlan(ctx, input),
		),
		get_web_traffic: lookup(
			"checking",
			"Hent besøkstall for ifinavet.no, Bifrost og Hugin fra PostHog: utvikling per måned det siste året, mest besøkte sider og hvor besøkene kommer fra.",
			z.object({
				days: z.number().int().min(1).max(365).describe("Antall dager bakover, vanligvis 30."),
			}),
			({ days }) => loadTraffic(days),
		),
		search_web: lookup(
			"browsing",
			"Søk på nettet etter offentlig informasjon om noe utenfor Navet, for eksempel hva en bedrift driver med, nyheter om den eller stillinger den lyser ut. Søketeksten sendes ut av Navet. Ta derfor aldri med navn på personer, e-postadresser, telefonnumre eller noe som bare står i dokumentene eller i Bifrost. Navn på bedrifter er greit.",
			z.object({ query: z.string().min(1).max(200) }),
			async ({ query }) =>
				++webSearches > MAX_WEB_SEARCHES ? NO_MORE_SEARCHES : await searchWeb(query),
		),
	};
}
