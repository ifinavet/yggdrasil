import { isActiveStatus, isReadyForOffer, STATUS_LABELS } from "@workspace/shared/semester/labels";
import { getConvexErrorMessage, pluralize } from "@workspace/shared/utils";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../functions";
import { listApplicationsInSemester } from "../../semesterPlanning/applications/helper";
import { findLatestOffer } from "../../semesterPlanning/offers/helper";
import { type Action, buildTextInput, dateInput, defineAction, listValues } from "./define";
import {
	canPlanSemesters,
	formatLongDay,
	formatSemester,
	LOST_OFFER_NOTICE,
	PLAN_PATH,
	requireApplicationMatch,
	requireNamedSemester,
	semesterTarget,
} from "./semesterTargets";

const MAX_DATES_LENGTH = 10_000;
const DATE_LINE = /^(.+):\s*(\S+)$/;
const DATE_LINE_ERROR = "Skriv linjen som «Navn på bedriften: ÅÅÅÅ-MM-DD».";

const { applications, offers } = api.semesterPlanning;

type Application = Doc<"companyApplications">;
type DateChange = Readonly<{ application: Application; name: string; date: string }>;

async function mapCollectingProblems<Item, Output>(
	items: readonly Item[],
	getName: (item: Item) => string,
	run: (item: Item) => Output | Promise<Output>,
) {
	const outputs: Output[] = [];
	const problems: string[] = [];
	for (const item of items)
		try {
			outputs.push(await run(item));
		} catch (error) {
			if (!(error instanceof ConvexError)) throw error;
			problems.push(`${getName(item)}: ${getConvexErrorMessage(error)}`);
		}
	if (problems.length > 0) throw new ConvexError(problems.join("\n"));
	return outputs;
}

function parseDateLine(line: string) {
	const [, company = "", date] = DATE_LINE.exec(line) ?? [];
	const parsedDate = dateInput.safeParse(date);
	if (!parsedDate.success) throw new ConvexError(DATE_LINE_ERROR);
	return { company: company.trim(), date: parsedDate.data };
}

async function describeDateChange(ctx: QueryCtx, { application, name, date }: DateChange) {
	const { status, assignedDate, availableDates } = application;
	const hasPendingOffer = (await findLatestOffer(ctx, application._id))?.status === "pending";
	return {
		label: name,
		from: formatLongDay(assignedDate),
		to: [
			formatLongDay(date),
			!availableDates.includes(date) && "Bedriften har ikke sagt at datoen passer",
			status !== "applied" && `Status blir «${STATUS_LABELS.applied}»`,
			hasPendingOffer && LOST_OFFER_NOTICE,
		]
			.filter(Boolean)
			.join("\n"),
	};
}

async function saveDates(ctx: MutationCtx, changes: readonly DateChange[]) {
	const newDates = new Set(changes.map(({ date }) => date));
	const getName = ({ name }: DateChange) => name;
	const saveDate = (application: Application, date: string | null) =>
		ctx.runMutation(applications.mutations.assignDate, { applicationId: application._id, date });
	const blocking = changes.filter(
		({ application: { assignedDate } }) => assignedDate && newDates.has(assignedDate),
	);
	await mapCollectingProblems(blocking, getName, ({ application }) => saveDate(application, null));
	await mapCollectingProblems(changes, getName, ({ application, date }) =>
		saveDate(application, date),
	);
}

export const assignDates: Action = defineAction({
	description:
		"Gi flere søknader i ett semester dato på ett kort, eller bytt dato mellom dem. Bruk den i stedet for applications.assignDate når det gjelder mer enn én søknad. Søknader som er bekreftet, må flyttes med applications.assignDate.",
	input: z.object({
		...semesterTarget,
		dates: buildTextInput(MAX_DATES_LENGTH).describe(
			"Én linje per søknad, for eksempel «Eksempel AS: 2027-02-09». Bruk navnene fra get_semester_plan.",
		),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { dates, ...target }) => {
		const semester = await requireNamedSemester(ctx, target);
		const candidates = (await listApplicationsInSemester(ctx, semester._id))
			.filter(({ status }) => isActiveStatus(status))
			.map((application) => ({ application, semester }));
		const lines = dates
			.split("\n")
			.map((line) => line.trim())
			.filter(Boolean);
		const seenIds = new Set<string>();
		const requestedChanges = await mapCollectingProblems(
			lines,
			(line) => line,
			(line) => {
				const { company, date } = parseDateLine(line);
				const { application } = requireApplicationMatch(candidates, company);
				if (seenIds.has(application._id)) throw new ConvexError("Bedriften står to ganger.");
				seenIds.add(application._id);
				if (application.status === "confirmed" && application.assignedDate !== date)
					throw new ConvexError(
						"Bedriften har takket ja. Flytt den alene med applications.assignDate.",
					);
				return { application, name: application.registry.name, date };
			},
		);
		const changes = requestedChanges.filter(
			({ application, date }) => application.assignedDate !== date,
		);
		return {
			title: `Gi dato til ${pluralize(changes.length, "søknad", "søknader")} ${formatSemester(semester)}`,
			changes: await Promise.all(changes.map((change) => describeDateChange(ctx, change))),
			path: PLAN_PATH,
			save: () => saveDates(ctx, changes),
		};
	},
});

export const createOffers: Action = defineAction({
	description:
		"Lag tilbud til alle søknadene i et semester som har fått dato, men ikke tilbud. Bruk den i stedet for applications.createOffer når det gjelder alle. Datoene må være lagret først. Bifrost sender ingen e-post, så brukeren må selv sende lenkene fra søknadene.",
	input: z.object(semesterTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const semester = await requireNamedSemester(ctx, target);
		const semesterApplications = await listApplicationsInSemester(ctx, semester._id);
		const ready = semesterApplications.filter(isReadyForOffer);
		if (ready.length === 0)
			throw new ConvexError(
				"Ingen søknader venter på tilbud. En søknad må ha fått dato, og kan ikke ha fått tilbud allerede.",
			);
		const undated = semesterApplications.filter(
			({ status, assignedDate }) => status === "applied" && !assignedDate,
		);
		return {
			title: `Lag tilbud til ${pluralize(ready.length, "søknad", "søknader")} ${formatSemester(semester)}`,
			changes: [
				...ready.map(({ registry, assignedDate }) => ({
					label: registry.name,
					to: formatLongDay(assignedDate) ?? "",
				})),
				...listValues({
					"Får ikke tilbud fordi de mangler dato": undated
						.map(({ registry }) => registry.name)
						.join("\n"),
					Etterpå: "Kopier lenken på hver søknad og send den til bedriften selv",
				}),
			],
			path: PLAN_PATH,
			save: () =>
				mapCollectingProblems(
					ready,
					({ registry }) => registry.name,
					({ _id }) => ctx.runMutation(offers.mutations.sendOffer, { applicationId: _id }),
				),
		};
	},
});
