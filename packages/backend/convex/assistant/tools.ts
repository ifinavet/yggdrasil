import { z } from "zod";
import { internal } from "../_generated/api";
import type { ActionCtx } from "../functions";
import { getBifrostOrigin } from "../lib/origins";
import { Codebase } from "./codebase";
import { defineTool } from "./defineTool";
import type { Entry } from "./library";
import { LOOKUPS } from "./lookups";
import { formatData, type LookupResult } from "./lookups/define";
import { AREA_KEYS, AREAS } from "./scope";
import type { SourceList } from "./sources";
import { loadTraffic } from "./traffic";
import { searchWeb } from "./web";

const MAX_WEB_SEARCHES = 3;
const NO_MORE_SEARCHES = "Du kan ikke søke mer på nettet. Svar med det du har funnet.";

const CODE_RULES = `Slik bruker du kildekoden:
- Les filene med read_code før du svarer, og finn reglene i packages/backend/convex, ikke bare skjermbildet. Står en frist eller grense som et navn i koden, slår du opp verdien.
- Koden avgjør hva systemene gjør, og rutinene avgjør hva folk skal gjøre. Koden viser aldri hva som er registrert i systemene.
- Forklar systemene for en som aldri har sett kode: hva som setter noe i gang, hva systemet gjør selv, hva folk må gjøre, og fristene. Bruk ordene som står på skjermen. Oversett navn og statuser fra koden til vanlige ord, for eksempel «har fått tilbud om plass», og ta bare med filnavn og kode når brukeren spør om koden. Ta med kildenummeret. Du kan bruke opptil 300 ord.`;

const areaNames = AREA_KEYS.map((key) => `${key} = ${AREAS[key]}`).join(", ");
const areaHelp = `Avgrens til ett område: ${areaNames}.`;

const area = z.enum(AREA_KEYS).optional().describe(areaHelp);

const getDriveId = (link: string) => /(?:\/d\/|[?&]id=)([\w-]+)/.exec(link)?.[1];

type FoundEntry = Entry & Pick<LookupResult, "isRestricted">;

const toEntry = ({ title, path, data, isRestricted }: LookupResult): FoundEntry => ({
	key: `${path} ${title}`,
	title,
	url: new URL(path, getBifrostOrigin()).href,
	detail: "Bifrost, oppdatert nå",
	text: formatData(data),
	isRestricted,
});

export function createTools(ctx: ActionCtx, sources: SourceList, isChannel: boolean) {
	const codebase = new Codebase();
	let webSearches = 0;

	const createTool = <Input>(
		description: string,
		inputSchema: z.ZodType<Input>,
		find: (input: Input) => Promise<FoundEntry | FoundEntry[] | string | null>,
		rules?: readonly string[],
	) =>
		defineTool(description, inputSchema, async (input) => {
			try {
				const result = await find(input);
				if (typeof result === "string") return { text: result, outcome: "failed" };
				const foundEntries = [result ?? []].flat();
				const toolEntries = foundEntries.map((entry) => sources.show(entry));
				if (toolEntries.length === 0) return { text: "Fant ingenting.", outcome: "empty" };
				return {
					text: toolEntries.map(({ text }) => text).join("\n\n"),
					links: toolEntries.map(({ link }) => link),
					isRestricted: foundEntries.some(({ isRestricted }) => isRestricted),
					rules,
				};
			} catch (error) {
				console.error("A lookup for the assistant failed", error);
				return {
					text: "Oppslaget feilet. Si at akkurat dette ikke kunne hentes nå.",
					outcome: "failed",
				};
			}
		});

	const lookupTools = Object.entries(LOOKUPS).map(([name, { description, input, find, rules }]) => [
		name,
		createTool(
			description,
			input,
			async (args) => {
				const lookupResult = await find(ctx, args, isChannel);
				return typeof lookupResult === "string" ? lookupResult : [lookupResult].flat().map(toEntry);
			},
			rules,
		),
	]);

	return {
		...Object.fromEntries(lookupTools),
		search_documents: createTool(
			"Søk i dokumentene og ressursene. Søket finner bare eksakte ord, så gi ordet brukeren selv brukte som det første søket, og flere korte søk med synonymer, forkortelser og bøyninger, for eksempel bedpres og bedriftspresentasjon. Les først det treffet som har brukerens ord i tittelen. Regnskap, budsjett, overskudd per år, semesterplaner med ansvarlige og kontaktpersoner i bedriftene, medieplanen og oversikten over hvilke bedrifter som har svart ligger også her. Gir utdrag, ikke hele dokumenter. Et treff kan handle om det du søker etter uten at utdraget viser det, så les dokumentet med read_document når utdraget ikke gir svaret.",
			z.object({ queries: z.array(z.string().min(1).max(200)).min(1).max(4), area }),
			(input) => ctx.runQuery(internal.assistant.library.search, input),
		),
		list_documents: createTool(
			"List titler med dato, nyeste først. Bruk den for spørsmål om det siste eller nyeste, eller for å se alt i et område. Uten område får du ressursene i Bifrost.",
			z.object({ area }),
			(input) => ctx.runQuery(internal.assistant.library.list, input),
			["Et møte med dato fram i tid er ikke holdt ennå."],
		),
		read_document: createTool(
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
		search_code: createTool(
			"Søk i kildekoden til systemene, slik de kjører nå. Bruk den når spørsmålet gjelder hva Bifrost, Hugin eller ifinavet.no gjør, for eksempel hvem som har tilgang til noe, når en mail går ut eller hvorfor en knapp mangler, og når du må sjekke at det et dokument sier om systemene stemmer. Gir filer med linjene som passer. Søket finner bare eksakte ord og deler av ord, så gi noen få stikkord og aldri hele spørsmål. Søk på engelsk etter regler og på norsk etter tekst på skjermen. Påmelding er registrations, venteliste er waitlist, prikker er points, påminnelser er reminders, opptak er admissions, tilbakemeldinger er feedback, søknader fra bedrifter er semesterPlanning, styremøter er boardMeetings, stillingsannonser er jobListings, faktura er invoicing og tilganger er accessRights. apps/bifrost er Bifrost, apps/midgard er ifinavet.no, apps/hugin er skjemaene for studenter og bedrifter, packages/backend/convex er reglene, tilgangene og utsendingene bak alle tre, packages/shared er felles regler og grenser, og packages/emails er mailene.",
			z.object({ queries: z.array(z.string().trim().min(1).max(100)).min(1).max(6) }),
			({ queries }) => codebase.search(queries),
			[CODE_RULES],
		),
		read_code: createTool(
			"Les en fil i kildekoden. Lange filer kommer i deler.",
			z.object({
				path: z.string().max(300).describe("Hele stien, slik den står i et søk."),
				fromLine: z.number().int().min(1).default(1).describe("Første linje, vanligvis 1."),
			}),
			({ path, fromLine }) => codebase.read(path, fromLine),
			[CODE_RULES],
		),
		get_web_traffic: createTool(
			"Hent besøkstall for ifinavet.no, Bifrost og Hugin fra PostHog: utvikling per måned det siste året, mest besøkte sider og hvor besøkene kommer fra.",
			z.object({
				days: z.number().int().min(1).max(365).describe("Antall dager bakover, vanligvis 30."),
			}),
			({ days }) => loadTraffic(days),
		),
		search_web: createTool(
			"Søk på nettet etter offentlig informasjon om noe utenfor Navet, for eksempel hva en bedrift driver med, nyheter om den eller stillinger den lyser ut, eller når brukeren ber deg søke på nettet. Ett søk er som regel nok. Søketeksten sendes ut av Navet. Ta derfor aldri med navn på personer, e-postadresser, telefonnumre eller noe som bare står i dokumentene eller i Bifrost. Navn på bedrifter er greit.",
			z.object({ query: z.string().min(1).max(200) }),
			async ({ query }) =>
				++webSearches > MAX_WEB_SEARCHES ? NO_MORE_SEARCHES : await searchWeb(query),
			[
				"Rutiner, priser, vedtak og avtaler i Navet tar du alltid fra dokumentene og Bifrost, og de gjelder foran det som står på nettet.",
			],
		),
	};
}
