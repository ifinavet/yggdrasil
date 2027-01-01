"use client";

import { Fold } from "@workspace/ui/components/fold";
import { Step, StepList } from "@workspace/ui/components/step-list";
import {
	Bell,
	ChartNoAxesColumn,
	Code,
	Database,
	FileText,
	Globe,
	ListChecks,
	type LucideIcon,
	Mail,
	Pencil,
	Search,
	Users,
} from "lucide-react";
import type { AssistantAnswer } from "./answer";

type ToolCall = NonNullable<AssistantAnswer["toolCalls"]>[number];
type ToolLink = NonNullable<ToolCall["links"]>[number];
type Verb = Readonly<{ active: string; finished: string; failed: string }>;
type Tool = Readonly<{ icon: LucideIcon; verb: Verb; object?: string }>;

const FETCH: Verb = { active: "Henter", finished: "Hentet", failed: "Klarte ikke å hente" };
const READ: Verb = { active: "Leser", finished: "Leste", failed: "Klarte ikke å lese" };
const SEARCH: Verb = { active: "Søker", finished: "Søkte", failed: "Klarte ikke å søke" };
const CHECK: Verb = { active: "Sjekker", finished: "Sjekket", failed: "Klarte ikke å sjekke" };
const CREATE: Verb = { active: "Lager", finished: "Laget", failed: "Klarte ikke å lage" };

const UNKNOWN_TOOL: Tool = { icon: Database, verb: FETCH, object: "informasjon" };
const TOOLS: Readonly<Record<string, Tool>> = {
	find_actions: { icon: Pencil, verb: CHECK, object: "hva som kan endres" },
	get_board_meetings: { icon: Database, verb: FETCH, object: "styremøter" },
	get_companies: { icon: Database, verb: FETCH, object: "bedrifter" },
	get_emails: { icon: Mail, verb: FETCH, object: "e-poster" },
	get_event_details: { icon: Database, verb: FETCH, object: "arrangementet" },
	get_event_feedback: { icon: Database, verb: FETCH, object: "tilbakemeldinger" },
	get_event_figures: {
		icon: ChartNoAxesColumn,
		verb: { active: "Sammenligner", finished: "Sammenlignet", failed: "Klarte ikke å sammenligne" },
		object: "arrangementer",
	},
	get_event_tasks: { icon: ListChecks, verb: FETCH, object: "sjekklisten" },
	get_event_traffic: {
		icon: ChartNoAxesColumn,
		verb: FETCH,
		object: "besøk på arrangementene",
	},
	get_events: { icon: Database, verb: FETCH, object: "arrangementer" },
	get_forecast: {
		icon: ChartNoAxesColumn,
		verb: FETCH,
		object: "grunnlaget for en prognose",
	},
	get_invoices: { icon: Database, verb: FETCH, object: "fakturaer" },
	get_job_listings: { icon: Database, verb: FETCH, object: "stillingsannonser" },
	get_members: { icon: Users, verb: FETCH, object: "kontaktinfo til interne" },
	get_organization: { icon: Database, verb: FETCH, object: "organisasjonen" },
	get_pages: { icon: FileText, verb: FETCH, object: "sider" },
	get_products: { icon: Database, verb: FETCH, object: "produkter" },
	get_reminders: { icon: Bell, verb: FETCH, object: "påminnelsene dine" },
	get_semester_plan: { icon: Database, verb: FETCH, object: "semesterplanen" },
	get_statistics: { icon: ChartNoAxesColumn, verb: FETCH, object: "statistikk" },
	get_study_programs: { icon: ChartNoAxesColumn, verb: FETCH, object: "tall per studieprogram" },
	get_web_traffic: { icon: ChartNoAxesColumn, verb: FETCH, object: "besøkstall" },
	list_documents: { icon: FileText, verb: READ, object: "dokumentlisten" },
	propose_action: { icon: Pencil, verb: CREATE, object: "et forslag" },
	read_code: { icon: Code, verb: READ, object: "koden" },
	read_document: { icon: FileText, verb: READ },
	search_code: { icon: Code, verb: SEARCH, object: "i koden" },
	search_documents: { icon: Search, verb: SEARCH, object: "i dokumentene" },
	search_web: { icon: Globe, verb: SEARCH, object: "på nettet" },
	show_chart: { icon: ChartNoAxesColumn, verb: CREATE, object: "et diagram" },
};

const getTool = (name: string) => TOOLS[name] ?? UNKNOWN_TOOL;

export function getToolActivity(call?: Pick<ToolCall, "name">) {
	if (!call) return "listening";
	const { verb } = getTool(call.name);
	return verb === READ || verb === SEARCH ? "searching" : "solving";
}

export function formatToolCall(
	{ name, detail }: Pick<ToolCall, "name" | "detail">,
	state: keyof Verb,
) {
	const { verb, object = "et dokument" } = getTool(name);
	if (verb === READ && detail) return `${verb[state]} ${detail}`;
	return [`${verb[state]} ${object}`, detail].filter(Boolean).join(": ");
}

function StepLink({ url, children }: Readonly<{ url: string; children: string }>) {
	return (
		<a
			href={url}
			target="_blank"
			rel="noopener noreferrer"
			className="underline decoration-border underline-offset-4 hover:text-foreground hover:decoration-current"
		>
			{children}
		</a>
	);
}

function findTitleLink(title: string, links: readonly ToolLink[]) {
	const [link] = links;
	const isNamed = link && title.toLowerCase().includes(link.title.toLowerCase());
	return links.length === 1 && isNamed ? link : undefined;
}

function ToolStep({ call }: Readonly<{ call: ToolCall }>) {
	const { links = [], hiddenLinks, outcome } = call;
	const title = formatToolCall(call, outcome === "failed" ? "failed" : "finished");
	const titleLink = findTitleLink(title, links);
	return (
		<Step
			icon={getTool(call.name).icon}
			title={titleLink ? <StepLink url={titleLink.url}>{title}</StepLink> : title}
		>
			{outcome === "empty" && <p>Fant ingenting</p>}
			{!titleLink && links.length > 0 && (
				<ul className="grid gap-1">
					{links.map((link) => (
						<li key={link.url}>
							<StepLink url={link.url}>{link.title}</StepLink>
						</li>
					))}
					{hiddenLinks && <li>og {hiddenLinks} til</li>}
				</ul>
			)}
		</Step>
	);
}

export function ToolCalls({ calls }: Readonly<{ calls: readonly ToolCall[] }>) {
	return (
		<Fold variant="inline" title={`${calls.length} steg`} className="ph-no-capture">
			<StepList>
				{calls.map((call) => (
					<ToolStep key={call.id} call={call} />
				))}
			</StepList>
		</Fold>
	);
}
