import type { OrganizerRole } from "@workspace/shared/constants";
import { isValidContactEmail } from "@workspace/shared/events/planning";
import { normalizeEmail } from "@workspace/shared/iam";
import { EVENT_SEMESTERS, formatOsloMonthName, getEventSemester } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	adminRoles,
	hasCurrentUserRole,
	hasUserRole,
	internalRoles,
	requireRole,
} from "../auth/accessRights";
import { loadEventFeedbackStatus } from "../feedback/eventStatus";
import { internalQuery, type QueryCtx, query } from "../functions";
import { findUserAccount } from "../iam/accounts";
import { getPlanRights } from "../semesterPlanning/access";
import { isArchivedEvent } from "./archive/helper";
import { loadImportedOrganizers } from "./archive/organizers";
import {
	countRegistrationsWithStatus,
	getEventByIdentifier,
	getLeadingRole,
	loadSemesterEvents,
	pickPublicEventFields,
} from "./helper";

export const eventSemesterValidator = v.union(
	...EVENT_SEMESTERS.map((semester) => v.literal(semester)),
);

export const getLatest = query({
	args: {
		n: v.number(),
	},
	handler: async (ctx, { n }) => {
		const firstDayOfThisWeek = new Date(
			new Date().setDate(new Date().getDate() - new Date().getDay()),
		);

		const events = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) => q.gte("eventStart", firstDayOfThisWeek.getTime()))
			.filter((q) => q.eq(q.field("published"), true))
			.order("asc")
			.take(n);

		const eventWithOrganizers = await Promise.all(
			events.map(async (event) => {
				const organizers = await getOrganizers(ctx, event._id);

				return {
					...pickPublicEventFields(event),
					organizers: organizers.map(pickPublicOrganizerFields),
				};
			}),
		);

		return eventWithOrganizers;
	},
});

export const getUpcoming = query({
	args: {
		n: v.number(),
	},
	handler: async (ctx, { n }) => {
		const events = await ctx.db
			.query("events")
			.withIndex("by_eventStart", (q) => q.gte("eventStart", Date.now()))
			.filter((q) => q.eq(q.field("published"), true))
			.order("asc")
			.take(n);

		return attachHostingCompany(ctx, events);
	},
});

async function attachHostingCompany(ctx: QueryCtx, events: Doc<"events">[]) {
	const loadCompany = createCompanyLoader(ctx);
	return Promise.all(
		events.map(async (event) => {
			const company = await loadCompany(event.hostingCompany);
			return {
				...pickPublicEventFields(event),
				hostingCompanyName: company.name,
				hostingCompanyLogoUrl: company.logoUrl,
			};
		}),
	);
}

export const getAllEvents = internalQuery({
	args: {
		semester: eventSemesterValidator,
		year: v.number(),
		status: v.optional(v.string()),
	},
	handler: async (ctx, { semester, year }) => {
		const events = await loadSemesterEvents(ctx, semester, year);

		const eventsWithCompany = await Promise.all(
			events.map(async (event) => {
				const company = await ctx.db.get(event.hostingCompany);
				return { ...event, hostingCompanyName: company?.name ?? "Ukjent" };
			}),
		);

		return eventsWithCompany;
	},
});

export const getAll = query({
	args: {
		semester: eventSemesterValidator,
		year: v.number(),
	},
	handler: async (ctx, { semester, year }) => {
		const user = await requireRole(ctx, internalRoles);
		const events = await loadSemesterEvents(ctx, semester, year);

		const loadCompany = createCompanyLoader(ctx);

		return await Promise.all(
			events.map(async (event) => {
				const organizers = event.importedOrganizers
					? await loadImportedOrganizers(ctx, event)
					: await getOrganizers(ctx, event._id);
				const viewerRole = getLeadingRole(
					organizers
						.filter((organizer) => organizer.userId === user._id)
						.map((organizer) => organizer.role),
				);
				const [company, registered, pending, waitlist, feedbackStatus] = await Promise.all([
					loadCompany(event.hostingCompany),
					countRegistrationsWithStatus(ctx, event._id, "registered"),
					countRegistrationsWithStatus(ctx, event._id, "pending"),
					countRegistrationsWithStatus(ctx, event._id, "waitlist"),
					loadEventFeedbackStatus(ctx, event._id),
				]);

				return {
					_id: event._id,
					slug: event.slug,
					title: event.title,
					eventStart: event.eventStart,
					registrationOpens: event.registrationOpens,
					location: event.location,
					participationLimit: event.participationLimit,
					externalEvent: event.externalEvent,
					published: event.published,
					companyName: company.name,
					companyLogoUrl: company.logoUrl,
					leadName:
						organizers.find((organizer) => organizer.role === "hovedansvarlig")?.name ?? null,
					viewerRole,
					myRole: viewerRole,
					registeredCount: registered + pending,
					importedTurnout: event.importedTurnout ?? null,
					waitlistCount: waitlist,
					feedbackStatus,
				};
			}),
		);
	},
});

export async function loadCompanyWithLogo(ctx: QueryCtx, companyId: Id<"companies">) {
	const company = await ctx.db.get(companyId);
	if (!company) return { name: "Ukjent", logoUrl: null };
	const logo = await ctx.db.get(company.logo);
	return { name: company.name, logoUrl: logo ? await ctx.storage.getUrl(logo.image) : null };
}

export function createCompanyLoader(ctx: QueryCtx) {
	const companies = new Map<Id<"companies">, ReturnType<typeof loadCompanyWithLogo>>();
	return (companyId: Id<"companies">) => {
		const loaded = companies.get(companyId) ?? loadCompanyWithLogo(ctx, companyId);
		companies.set(companyId, loaded);
		return loaded;
	};
}

export const getCurrentSemester = query({
	args: {
		isExternal: v.boolean(),
	},
	handler: async (ctx, { isExternal }) => {
		const events: Array<Doc<"events"> & { hostingCompanyName: string }> = (
			await ctx.runQuery(internal.events.queries.getAllEvents, getEventSemester(Date.now()))
		).filter((q) => q.published === true);

		const filteredEvents = events.filter((event) => {
			const externalEvent = event.externalEvent ?? Boolean(event.externalUrl?.length);
			return externalEvent === isExternal;
		});

		const [eventsWithLogo, participationCounts] = await Promise.all([
			attachHostingCompany(ctx, filteredEvents),
			Promise.all(
				filteredEvents.map(async (event) => {
					const registrations = await ctx.db
						.query("registrations")
						.withIndex("by_eventIdStatusAndRegistrationTime", (q) => q.eq("eventId", event._id))
						.collect();
					const participationCount = registrations.filter(
						(q) => q.status === "registered" || q.status === "pending",
					).length;
					return [event._id, participationCount] as const;
				}),
			),
		]);
		const countByEvent = new Map(participationCounts);

		const eventsWithParticipationCount = eventsWithLogo.map((event) => ({
			...event,
			participationCount: countByEvent.get(event._id) ?? 0,
		}));

		const eventsByMonth: Record<string, typeof eventsWithParticipationCount> = {};

		eventsWithParticipationCount.forEach((event) => {
			const monthName = formatOsloMonthName(event.eventStart);

			eventsByMonth[monthName] ??= [];
			eventsByMonth[monthName].push(event);
		});

		return eventsByMonth;
	},
});

export const getEvent = query({
	args: {
		identifier: v.string(),
	},
	handler: async (ctx, { identifier }) => {
		const event = await getEventByIdentifier(ctx, identifier);

		const mayViewInternalFields = await hasCurrentUserRole(ctx, internalRoles);
		if ((!event.published || isArchivedEvent(event)) && !mayViewInternalFields) {
			throw new ConvexError("Arrangementet ble ikke funnet.");
		}

		const company = await ctx.db.get(event.hostingCompany);
		const [organizers, importedOrganizers, foodItem, logo] = await Promise.all([
			getOrganizers(ctx, event._id),
			loadImportedOrganizers(ctx, event),
			event.foodItem ? ctx.db.get(event.foodItem) : null,
			company ? ctx.db.get(company.logo) : null,
		]);

		const visibleEvent: Omit<Doc<"events">, "semesterId"> = mayViewInternalFields
			? event
			: pickPublicEventFields(event);

		return {
			...visibleEvent,
			foodName: foodItem?.name ?? null,
			hostingCompanyName: company?.name ?? "Ukjent",
			hostingCompanyDescription: company?.description ?? "",
			hostingCompanyLogoUrl: logo ? await ctx.storage.getUrl(logo.image) : null,
			organizers: organizers.map(pickPublicOrganizerFields),
			importedOrganizers,
		};
	},
});

export const getLinks = query({
	args: { identifier: v.string() },
	returns: v.object({
		companyId: v.optional(v.id("companies")),
		applicationId: v.optional(v.id("companyApplications")),
	}),
	handler: async (ctx, { identifier }) => {
		const user = await requireRole(ctx, internalRoles);
		const event = await getEventByIdentifier(ctx, identifier);
		const [isAdmin, { canPlan }] = await Promise.all([
			hasUserRole(ctx, user._id, adminRoles),
			getPlanRights(ctx, user._id),
		]);
		const [company, application] = await Promise.all([
			isAdmin ? ctx.db.get(event.hostingCompany) : null,
			canPlan
				? ctx.db
						.query("companyApplications")
						.withIndex("by_eventId", (q) => q.eq("eventId", event._id))
						.first()
				: null,
		]);
		return { companyId: company?._id, applicationId: application?._id };
	},
});

export async function getOrganizers(ctx: QueryCtx, eventId: Id<"events">) {
	const organizers = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.collect();

	const organizersWithName = await Promise.all(
		organizers.map(async (organizer) => {
			const [user, account] = await Promise.all([
				ctx.db.get(organizer.userId),
				ctx.db
					.query("memberAccounts")
					.withIndex("by_userId", (q) => q.eq("userId", organizer.userId))
					.unique(),
			]);
			if (!user)
				return {
					id: organizer._id,
					name: "Ukjent ansvarlig",
					role: "medhjelper" as OrganizerRole,
					userId: organizer.userId,
					imageUrl: "",
					email: "",
				};

			return {
				id: organizer._id,
				name: `${user.firstName} ${user.lastName}`,
				role: organizer.role,
				userId: organizer.userId,
				imageUrl: user.image,
				email: user.email,
				slackUserId:
					!user.deleted && account?.stage === "active" && !account.slackDeactivatedAt
						? account.slackUserId
						: undefined,
			};
		}),
	);

	return organizersWithName;
}

type Organizer = Awaited<ReturnType<typeof getOrganizers>>[number];

function pickPublicOrganizerFields({ id, name, role, userId, imageUrl, email }: Organizer) {
	return { id, name, role, userId, imageUrl, email };
}

export async function getOrganizerEmails(
	ctx: QueryCtx,
	eventId: Id<"events">,
	except: string | string[] = [],
) {
	const organizers = await getOrganizers(ctx, eventId);
	const addresses = await Promise.all(
		organizers
			.filter((organizer) => organizer.email)
			.map(async (organizer) => {
				const account = await findUserAccount(ctx, organizer.userId, organizer.email);
				return account?.stage === "active" ? account.workspaceEmail : organizer.email;
			}),
	);
	const excluded = new Set([except].flat().map((address) => normalizeEmail(address)));
	return [...new Set(addresses)].filter(
		(address) => isValidContactEmail(address) && !excluded.has(normalizeEmail(address)),
	);
}

export const getPossibleSemesters = query({
	handler: async (ctx) => {
		const firstEvent = await ctx.db.query("events").withIndex("by_eventStart").order("asc").first();
		const lastEvent = await ctx.db.query("events").withIndex("by_eventStart").order("desc").first();

		if (!firstEvent || !lastEvent) {
			return [getEventSemester(Date.now())];
		}

		const firstYear = getEventSemester(firstEvent.eventStart).year;
		const lastYear = getEventSemester(lastEvent.eventStart).year;

		const possibleSemesters = [];
		for (let year = firstYear; year <= lastYear; year++) {
			possibleSemesters.push(...EVENT_SEMESTERS.map((semester) => ({ year, semester })));
		}

		return possibleSemesters;
	},
});

export const getOrganizersByEventId = query({
	args: {
		id: v.id("events"),
	},
	handler: async (ctx, { id }) => {
		const event = await ctx.db.get(id);
		if (!event) {
			throw new ConvexError("Arrangementet ble ikke funnet.");
		}

		if (!event.published && !(await hasCurrentUserRole(ctx, internalRoles))) {
			throw new ConvexError("Arrangementet ble ikke funnet.");
		}

		const organizers = await ctx.db
			.query("eventOrganizers")
			.withIndex("by_eventId", (q) => q.eq("eventId", id))
			.collect();

		const organizersWithName = await Promise.all(
			organizers.map(async (organizer) => {
				const user = await ctx.db.get(organizer.userId);
				return {
					...organizer,
					name: `${user?.firstName ?? "Ukjent"} ${user?.lastName ?? "Ansvarlig"}`,
				};
			}),
		);

		return organizersWithName;
	},
});
