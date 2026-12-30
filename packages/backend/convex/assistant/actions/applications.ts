import { MAX_FOOD_NAME_LENGTH } from "@workspace/shared/events/food";
import {
	applicationContactSchema,
	applicationEditSchema,
} from "@workspace/shared/semester/application";
import {
	APPLICATION_STATUSES,
	type ApplicationStatus,
	DECLINE_REASON_LABELS,
	DECLINE_REASONS,
	formatSemesterName,
	REJECTION_REASON_LABELS,
	REJECTION_REASONS,
	STATUS_LABELS,
} from "@workspace/shared/semester/labels";
import {
	MAX_INTERNAL_NOTES_LENGTH,
	MAX_OFFER_COMMENT_LENGTH,
} from "@workspace/shared/semester/limits";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { findLatestCampaign } from "../../feedback/delivery/campaigns";
import type { QueryCtx } from "../../functions";
import {
	findApplicationFoodItem,
	findCompanyProfile,
	listApplicationsInSemester,
	loadApplicationTeam,
} from "../../semesterPlanning/applications/helper";
import { findLatestOffer } from "../../semesterPlanning/offers/helper";
import { formatFullName } from "../../users/names";
import {
	type Action,
	buildDeletionUndo,
	buildTextInput,
	dateInput,
	defineAction,
	filterByName,
	getChange,
	listValues,
	requireMatch,
} from "./define";
import {
	canPlanSemesters,
	formatLongDay,
	formatSemester,
	PLAN_PATH,
	semesterTarget,
} from "./semesterTargets";
import {
	findFoodItem,
	findInternal,
	findProduct,
	formatDateTime,
	hasPendingInvoice,
} from "./targets";

const MAX_SEMESTERS = 20;
const MAX_LISTED_COMPANIES = 30;
const { applications, offers } = api.semesterPlanning;

const applicationTarget = {
	company: buildTextInput(200).describe("Navnet på bedriften som har søkt."),
	year: semesterTarget.year.optional(),
	term: semesterTarget.term.optional(),
	status: z
		.enum(APPLICATION_STATUSES)
		.optional()
		.describe("Statusen søknaden har nå. Bruk den når flere passer."),
};
const commentInput = buildTextInput(MAX_OFFER_COMMENT_LENGTH);
const { minStudents, maxStudents, description } = applicationEditSchema.shape;

type ApplicationTarget = z.output<z.ZodObject<typeof applicationTarget>>;

const getApplicationPath = ({ _id }: Doc<"companyApplications">) => `${PLAN_PATH}/soknad/${_id}`;

async function listCandidates(
	ctx: QueryCtx,
	{ year, term, status }: Pick<ApplicationTarget, "year" | "term" | "status">,
) {
	const semesters = await ctx.db
		.query("semesters")
		.withIndex("by_year_and_term", (q) => (year ? q.eq("year", year) : q))
		.order("desc")
		.take(MAX_SEMESTERS);
	const candidates = await Promise.all(
		semesters
			.filter((semester) => !term || semester.term === term)
			.map(async (semester) =>
				(await listApplicationsInSemester(ctx, semester._id)).map((application) => ({
					application,
					semester,
				})),
			),
	);
	return candidates.flat().filter(({ application }) => !status || application.status === status);
}

async function findApplication(ctx: QueryCtx, { company, ...filters }: ApplicationTarget) {
	const candidates = await listCandidates(ctx, filters);
	const names = [...new Set(candidates.map(({ application }) => application.registry.name))];
	const { application, semester } = requireMatch(
		filterByName(candidates, ({ application }) => [application.registry.name], company),
		({ application, semester }) =>
			[
				application.registry.name,
				formatSemesterName(semester.term, semester.year),
				STATUS_LABELS[application.status],
			].join(", "),
		`Fant ikke søknaden. Disse har søkt: ${names.slice(0, MAX_LISTED_COMPANIES).join(", ") || "ingen"}.`,
	);
	return { application, name: `${application.registry.name} (${formatSemester(semester)})` };
}

const describeDateLoss = (date: string) => getChange("Dato", formatLongDay(date), "Ingen dato");

const getStatusChange = ({ status }: Doc<"companyApplications">, newStatus: ApplicationStatus) =>
	getChange("Status", STATUS_LABELS[status], STATUS_LABELS[newStatus]);

async function describeOffer(ctx: QueryCtx, { _id }: Doc<"companyApplications">) {
	const offer = await findLatestOffer(ctx, _id);
	return listValues({
		Tilbud:
			offer?.status === "pending"
				? "Lenken bedriften har fått, slutter å virke for godt"
				: undefined,
	});
}

async function describeEvent(ctx: QueryCtx, { _id, eventId }: Doc<"companyApplications">) {
	const event = eventId ? await ctx.db.get(eventId) : null;
	const isKept = event !== null && (await findLatestCampaign(ctx, event._id)) !== null;
	return listValues({
		[isKept ? "Arrangement som blir stående uten søknad" : "Arrangement som fjernes"]: event?.title,
		Faktura: event && (await hasPendingInvoice(ctx, _id)) ? "Avlyses" : undefined,
	});
}

const describeLosses = async (ctx: QueryCtx, application: Doc<"companyApplications">) => [
	...(await describeOffer(ctx, application)),
	...(await describeEvent(ctx, application)),
];

async function loadUserName(ctx: QueryCtx, userId?: Id<"users">) {
	const user = userId ? await ctx.db.get(userId) : null;
	return user ? formatFullName(user) : undefined;
}

export const assignDate: Action = defineAction({
	description:
		"Gi en søknad en dato, eller flytt den til en annen. Har søknaden et arrangement, flyttes det også.",
	input: z.object({ ...applicationTarget, date: dateInput }),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { date, ...target }) => {
		const { application, name } = await findApplication(ctx, target);
		const hasEvent = application.eventId && (await ctx.db.get(application.eventId)) !== null;
		return {
			title: application.availableDates.includes(date)
				? `Gi ${name} en dato`
				: `Gi ${name} en dato de ikke har sagt at passer`,
			changes:
				application.assignedDate === date
					? []
					: [
							...getChange("Dato", formatLongDay(application.assignedDate), formatLongDay(date)),
							...(hasEvent
								? listValues({
										Arrangementet: "Flyttes til den nye datoen",
										Faktura: (await hasPendingInvoice(ctx, application._id))
											? "Følger den nye datoen"
											: undefined,
									})
								: [
										...getStatusChange(application, "applied"),
										...(await describeOffer(ctx, application)),
									]),
						],
			path: getApplicationPath(application),
			saveWithUndo: async () => {
				const { deletion } = await ctx.runMutation(applications.mutations.assignDate, {
					applicationId: application._id,
					date,
				});
				return buildDeletionUndo(deletion);
			},
		};
	},
});

export const clearDate: Action = defineAction({
	description: "Ta datoen fra en søknad. Har søknaden et utkast til arrangement, fjernes det.",
	input: z.object(applicationTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const { application, name } = await findApplication(ctx, target);
		return {
			title: `Ta datoen fra ${name}`,
			changes: application.assignedDate
				? [
						...describeDateLoss(application.assignedDate),
						...getStatusChange(application, "applied"),
						...(await describeLosses(ctx, application)),
					]
				: [],
			path: getApplicationPath(application),
			saveWithUndo: async () => {
				const { deletion } = await ctx.runMutation(applications.mutations.assignDate, {
					applicationId: application._id,
					date: null,
				});
				return buildDeletionUndo(deletion);
			},
		};
	},
});

export const createOffer: Action = defineAction({
	description:
		"Lag et tilbud til en bedrift som har fått dato. Bifrost sender ingen e-post, så brukeren må selv sende lenken fra søknaden.",
	input: z.object(applicationTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const { application, name } = await findApplication(ctx, target);
		return {
			title: `Lag tilbud til ${name}`,
			changes:
				application.status === "offer_sent"
					? []
					: listValues({
							Dato: formatLongDay(application.assignedDate),
							Etterpå: "Kopier lenken på søknaden og send den til bedriften selv",
						}),
			path: getApplicationPath(application),
			save: () => ctx.runMutation(offers.mutations.sendOffer, { applicationId: application._id }),
		};
	},
});

export const confirm: Action = defineAction({
	description: "Registrer at en bedrift har takket ja utenom Bifrost.",
	input: z.object({
		...applicationTarget,
		comment: commentInput.describe("Hvordan bedriften bekreftet."),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { comment, ...target }) => {
		const { application, name } = await findApplication(ctx, target);
		const statusChange = getStatusChange(application, "confirmed");
		return {
			title: `Registrer at ${name} har takket ja`,
			changes:
				statusChange.length > 0 ? [...statusChange, { label: "Kommentar", to: comment }] : [],
			path: getApplicationPath(application),
			save: () =>
				ctx.runMutation(offers.mutations.confirmManually, {
					applicationId: application._id,
					comment,
				}),
		};
	},
});

export const decline: Action = defineAction({
	description: "Registrer at en bedrift har takket nei utenom Bifrost.",
	input: z.object({
		...applicationTarget,
		comment: commentInput.describe("Hvordan bedriften takket nei."),
		reason: z.enum(DECLINE_REASONS).optional(),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { comment, reason, ...target }) => {
		const { application, name } = await findApplication(ctx, target);
		const statusChange = getStatusChange(application, "declined");
		return {
			title: `Registrer at ${name} har takket nei`,
			changes:
				statusChange.length > 0
					? [
							...statusChange,
							...listValues({ Grunn: reason && DECLINE_REASON_LABELS[reason], Kommentar: comment }),
						]
					: [],
			path: getApplicationPath(application),
			save: () =>
				ctx.runMutation(offers.mutations.declineManually, {
					applicationId: application._id,
					comment,
					reason,
				}),
		};
	},
});

export const reject: Action = defineAction({
	destructiveLabel: "Avslå søknaden",
	description:
		"Avslå en søknad fra en bedrift. Bedriften får ingen e-post, så brukeren må selv si fra. Et utkast til arrangement fjernes.",
	input: z.object({
		...applicationTarget,
		reason: z.enum(REJECTION_REASONS),
		comment: commentInput.optional(),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { comment, reason, ...target }) => {
		const { application, name } = await findApplication(ctx, target);
		const statusChange = getStatusChange(application, "rejected");
		return {
			title: `Avslå søknaden fra ${name}`,
			changes:
				statusChange.length > 0
					? [
							...statusChange,
							...listValues({ Grunn: REJECTION_REASON_LABELS[reason], Kommentar: comment }),
							...(await describeLosses(ctx, application)),
						]
					: [],
			path: getApplicationPath(application),
			saveWithUndo: async () =>
				buildDeletionUndo(
					await ctx.runMutation(applications.mutations.reject, {
						applicationId: application._id,
						reason,
						comment,
					}),
				),
		};
	},
});

export const archive: Action = defineAction({
	description:
		"Arkiver en søknad som ikke lenger er aktuell. Et utkast til arrangement fjernes. Bedriften får ingen e-post.",
	input: z.object({ ...applicationTarget, comment: commentInput.optional() }),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { comment, ...target }) => {
		const { application, name } = await findApplication(ctx, target);
		const statusChange = getStatusChange(application, "withdrawn");
		return {
			title: `Arkiver søknaden fra ${name}`,
			changes:
				statusChange.length > 0
					? [
							...statusChange,
							...listValues({ Kommentar: comment }),
							...(await describeLosses(ctx, application)),
						]
					: [],
			path: getApplicationPath(application),
			saveWithUndo: async () =>
				buildDeletionUndo(
					await ctx.runMutation(applications.mutations.withdraw, {
						applicationId: application._id,
						comment,
					}),
				),
		};
	},
});

export const reopen: Action = defineAction({
	description: "Åpne en avslått eller arkivert søknad igjen.",
	input: z.object(applicationTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const { application, name } = await findApplication(ctx, target);
		return {
			title: `Åpne søknaden fra ${name} igjen`,
			changes: [
				...getStatusChange(application, "applied"),
				...(application.assignedDate ? describeDateLoss(application.assignedDate) : []),
			],
			path: getApplicationPath(application),
			save: () =>
				ctx.runMutation(applications.mutations.reopen, { applicationId: application._id }),
		};
	},
});

export const remove: Action = defineAction({
	destructiveLabel: "Fjern søknaden",
	description: "Slett en arkivert søknad.",
	input: z.object(applicationTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const { application, name } = await findApplication(ctx, target);
		return {
			title: "Fjern søknad",
			changes: listValues({
				Bedrift: name,
				Status: STATUS_LABELS[application.status],
				"Søknaden kom": formatDateTime(application._creationTime),
			}),
			path: PLAN_PATH,
			saveWithUndo: async () =>
				buildDeletionUndo(
					await ctx.runMutation(applications.mutations.remove, { applicationId: application._id }),
				),
		};
	},
});

export const createEvent: Action = defineAction({
	description: "Lag et utkast til arrangement fra en bekreftet søknad.",
	input: z.object(applicationTarget),
	isAllowed: canPlanSemesters,
	plan: async (ctx, target) => {
		const { application, name } = await findApplication(ctx, target);
		const event = application.eventId ? await ctx.db.get(application.eventId) : null;
		const company = await findCompanyProfile(ctx, application);
		return {
			title: "Lag utkast til arrangement",
			changes: event
				? []
				: listValues({
						Bedrift: name,
						Dato: formatLongDay(application.assignedDate),
						"Ny bedrift opprettes": company ? undefined : application.registry.name,
						Faktura: "Planlegges, med mindre bedriften er hovedsponsor",
					}),
			path: getApplicationPath(application),
			save: () =>
				ctx.runMutation(applications.mutations.createEvent, { applicationId: application._id }),
		};
	},
});

export const updatePlanning: Action = defineAction({
	description:
		"Endre hvem som følger opp en søknad, maten, rommet eller de interne notatene. Ta bare med det som skal endres. Nye notater erstatter de gamle.",
	input: z.object({
		...applicationTarget,
		responsible: buildTextInput(100).optional().describe("Den interne som er hovedansvarlig."),
		orgResponsible: buildTextInput(100).optional().describe("Den interne som er org-ansvarlig."),
		food: buildTextInput(MAX_FOOD_NAME_LENGTH).optional().describe("Maten som serveres."),
		room: buildTextInput(200).optional(),
		internalNotes: buildTextInput(MAX_INTERNAL_NOTES_LENGTH).optional(),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { responsible, orgResponsible, food, room, internalNotes, ...target }) => {
		const { application, name } = await findApplication(ctx, target);
		const team = await loadApplicationTeam(ctx, application);
		const foodId = await findApplicationFoodItem(ctx, application);
		const currentFood = foodId ? await ctx.db.get(foodId) : null;
		const newLead = responsible ? await findInternal(ctx, responsible) : undefined;
		const newOrgLead = orgResponsible ? await findInternal(ctx, orgResponsible) : undefined;
		const newFood = food ? await findFoodItem(ctx, food) : undefined;
		return {
			title: `Endre planen for ${name}`,
			changes: [
				...getChange(
					"Hovedansvarlig",
					await loadUserName(ctx, team.responsibleUserId),
					newLead?.name,
				),
				...getChange(
					"Org-ansvarlig",
					await loadUserName(ctx, team.orgResponsibleUserId),
					newOrgLead?.name,
				),
				...getChange("Mat", currentFood?.name, newFood?.name),
				...getChange("Rom", application.room, room),
				...getChange("Interne notater", application.internalNotes, internalNotes),
			],
			path: getApplicationPath(application),
			save: () =>
				ctx.runMutation(applications.mutations.updatePlanningDetails, {
					applicationId: application._id,
					responsibleUserId: newLead?.userId,
					orgResponsibleUserId: newOrgLead?.userId,
					foodItem: newFood?._id,
					...(room ? { room } : {}),
					...(internalNotes ? { internalNotes } : {}),
				}),
		};
	},
});

export const update: Action = defineAction({
	description:
		"Rett det en bedrift har skrevet i søknaden: arrangementstype, antall studenter, beskrivelse eller kontaktperson. Ta bare med det som skal endres.",
	input: z.object({
		...applicationTarget,
		product: buildTextInput(200).optional().describe("Arrangementstypen. Se get_products."),
		minStudents: minStudents.optional(),
		maxStudents: maxStudents.optional(),
		description: description.optional(),
		contactName: applicationContactSchema.shape.name.optional(),
		contactEmail: applicationContactSchema.shape.email.optional(),
		contactPhone: applicationContactSchema.shape.phone.optional(),
	}),
	isAllowed: canPlanSemesters,
	plan: async (ctx, { product, contactName, contactEmail, contactPhone, ...input }) => {
		const { application, name } = await findApplication(ctx, input);
		const currentProduct = await ctx.db.get(application.productId);
		const newProduct = product ? await findProduct(ctx, product) : undefined;
		const contact = {
			name: contactName ?? application.contact.name,
			email: contactEmail ?? application.contact.email,
			phone: contactPhone ?? application.contact.phone,
		};
		const {
			minStudents = application.minStudents,
			maxStudents = application.maxStudents,
			description = application.description,
		} = input;
		const contactChanges = [
			...getChange("Kontaktperson", application.contact.name, contact.name),
			...getChange("E-post", application.contact.email, contact.email),
			...getChange("Telefon", application.contact.phone, contact.phone),
		];
		return {
			title: `Rett søknaden fra ${name}`,
			changes: [
				...getChange("Arrangementstype", currentProduct?.name, newProduct?.name),
				...getChange("Minst studenter", `${application.minStudents}`, `${minStudents}`),
				...getChange("Flest studenter", `${application.maxStudents}`, `${maxStudents}`),
				...getChange("Beskrivelse", application.description, description),
				...contactChanges,
			],
			path: getApplicationPath(application),
			save: () =>
				ctx.runMutation(applications.mutations.updateDetails, {
					applicationId: application._id,
					details: {
						productId: newProduct?._id,
						minStudents,
						maxStudents,
						description,
						...(contactChanges.length > 0 ? { contact } : {}),
					},
				}),
		};
	},
});
