import { z } from "zod";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../functions";
import { ACTION_AREA_LIST, ACTION_AREA_NAMES, getAreaRules } from "./actions";
import { defineTool, type ToolOutput } from "./defineTool";
import type { ActionRequest } from "./proposals";

const MAX_PROPOSALS = 5;
const MAX_TRIES = 2;
const FAILURE: ToolOutput = {
	text: "Dette feilet. Si at det ikke gikk nå.",
	outcome: "failed",
};

const ACTION_RULES = `Slik lager du et forslag:
- Når brukeren bare ba om endringen, er kortet hele svaret, og du skriver ingen tekst i tillegg. Be aldri brukeren om å bekrefte eller se på kortet, for det ser brukeren selv.
- Lag bare forslag til det brukeren har bedt om eller fortalt. Gjelder det noe som finnes fra før, henter du det først, for eksempel med get_event_details, get_pages, get_job_listings eller get_invoices.
- Mangler du noe du trenger, for eksempel klokkeslett eller rom, spør du om alt som mangler i én melding i stedet for å gjette. Valgfrie felter spør du ikke om.
- Nye annonser, arrangementer og sider blir utkast. Sett dem bare til publisert når brukeren ber om det.
- Skriver du en tekst for brukeren, for eksempel en annonse, bruker du bare fakta fra brukeren eller fra verktøyene.
- Det som blir slettet, og endringer i styremøter kan angres på kortet i ti sekunder.
- Opptak, tilgangsroller, skjuling av svar i rapporten og trekning av vinnere gjør brukeren selv i Bifrost. Finnes ikke handlingen, sier du at brukeren må gjøre det i Bifrost.`;

const getRequestKey = ({ action, input }: ActionRequest) =>
	JSON.stringify([action, Object.entries(input).sort(([a], [b]) => a.localeCompare(b))]);

async function retryTool(run: () => Promise<ToolOutput>) {
	for (let tries = 0; tries < MAX_TRIES; tries++)
		try {
			return await run();
		} catch (error) {
			console.error("A tool for changes in the assistant failed", error);
		}
	return FAILURE;
}

export function createActionTools(
	ctx: ActionCtx,
	proposals: Id<"assistantProposals">[],
	isChannel: boolean,
	canPropose = () => true,
) {
	const proposedKeys = new Set<string>();

	async function proposeAction(request: ActionRequest): Promise<ToolOutput> {
		if (!canPropose())
			return { text: "Forslaget ble ikke laget. Foreslå det på nytt.", outcome: "failed" };
		const requestKey = getRequestKey(request);
		if (proposedKeys.has(requestKey))
			return { text: "Dette forslaget vises allerede på et kort under svaret." };
		if (proposals.length >= MAX_PROPOSALS)
			return { text: "Du kan ikke lage flere forslag i dette svaret.", outcome: "failed" };
		const result = await ctx.runMutation(internal.assistant.proposalDrafts.propose, {
			...request,
			isChannel,
		});
		if ("problem" in result)
			return { text: `Forslaget ble ikke laget. ${result.problem}`, outcome: "failed" };
		proposals.push(result.proposalId);
		proposedKeys.add(requestKey);
		return { text: "Forslaget vises på et kort under svaret. Det er ikke lagret ennå." };
	}

	return {
		find_actions: defineTool(
			"Hent handlingene brukeren har tilgang til på et område i Bifrost, med feltene de trenger. Bruk den før propose_action. Uten område får du alle handlingene med en kort beskrivelse, men uten feltene, og det passer når brukeren spør hva du kan gjøre.",
			z.object({ area: z.enum(ACTION_AREA_NAMES).optional().describe(`${ACTION_AREA_LIST}.`) }),
			(request) =>
				retryTool(async () => ({
					text: await ctx.runQuery(internal.assistant.proposals.listActions, request),
					rules: [ACTION_RULES, ...getAreaRules(request.area)],
				})),
		),
		propose_action: defineTool(
			"Foreslå en endring i Bifrost. Ingenting lagres før brukeren bekrefter på kortet.",
			z.object({
				action: z.string().max(100).describe("Navnet fra find_actions."),
				input: z
					.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
					.describe("Feltene handlingen trenger."),
			}),
			async (request) => ({
				...(await retryTool(() => proposeAction(request))),
				rules: [ACTION_RULES, ...getAreaRules(request.action.split(".")[0])],
			}),
		),
	};
}
