import type { Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../functions";
import * as applicationBatches from "./applicationBatches";
import * as applications from "./applications";
import * as attendance from "./attendance";
import * as boardMeetings from "./boardMeetings";
import * as companies from "./companies";
import type { Action } from "./define";
import * as emails from "./emails";
import * as eventPlanning from "./eventPlanning";
import * as eventReports from "./eventReports";
import * as events from "./events";
import * as invoices from "./invoices";
import * as jobListings from "./jobListings";
import * as orders from "./orders";
import * as organization from "./organization";
import * as pages from "./pages";
import * as products from "./products";
import * as reminders from "./reminders";
import * as resources from "./resources";
import * as semesters from "./semesters";

type Area = { label: string; actions: Readonly<Record<string, Action>> };

const ACTION_AREAS: Readonly<Record<string, Area>> = {
	events: {
		label:
			"arrangementer, arrangører, mat, sjekkliste, påminnelser til de påmeldte, tilbakemeldingsskjema, rapport og skjemaet til bedriften",
		actions: { ...events, ...eventPlanning, ...eventReports },
	},
	attendance: { label: "oppmøte, avmelding og prikker for studenter", actions: attendance },
	jobListings: { label: "stillingsannonser", actions: jobListings },
	orders: { label: "bestillinger av stillingsannonser fra bedrifter", actions: orders },
	companies: { label: "bedrifter, kontaktpersoner og fakturaadresser", actions: companies },
	emails: { label: "sende e-post fra brukeren eller gruppen", actions: emails },
	invoices: { label: "fakturaer til bedrifter", actions: invoices },
	products: { label: "produkter og priser", actions: products },
	semesters: {
		label: "semestre, søknadsfrister og arrangementene i semesterplanen",
		actions: semesters,
	},
	applications: {
		label: "bedriftenes søknader om arrangement, med datoer, tilbud og svar",
		actions: { ...applications, ...applicationBatches },
	},
	boardMeetings: { label: "styremøter og straffepils", actions: boardMeetings },
	organization: {
		label: "kontaktinformasjonen, gruppene og vervene til de interne",
		actions: organization,
	},
	reminders: {
		label: "påminnelser og varsler om frister på Slack til brukeren selv",
		actions: reminders,
	},
	resources: { label: "artikler i Ressurser", actions: resources },
	pages: { label: "sider på ifinavet.no", actions: pages },
};

export const ACTION_AREA_NAMES = Object.keys(ACTION_AREAS);

export const ACTION_AREA_LIST = Object.entries(ACTION_AREAS)
	.map(([name, { label }]) => `${name} = ${label}`)
	.join("; ");

export const ACTIONS: ReadonlyMap<string, Action> = new Map(
	Object.entries(ACTION_AREAS).flatMap(([area, { actions }]) =>
		Object.entries(actions).map(([name, action]) => [`${area}.${name}`, action]),
	),
);

export async function describeActions(ctx: QueryCtx, userId: Id<"users">, area?: string) {
	const areaActions = [...ACTIONS].filter(([name]) => !area || name.startsWith(`${area}.`));
	const descriptions = await Promise.all(
		areaActions.map(async ([name, action]) => {
			if (!(await action.isAllowed(ctx, userId))) return [];
			const summary = `${name}: ${action.description}`;
			return area ? [`${summary}\nFelter: ${JSON.stringify(action.describeInput())}`] : [summary];
		}),
	);
	return descriptions.flat().join("\n\n") || "Brukeren har ikke tilgang til noe her i Bifrost.";
}
