import { type ArchivedCompany, eventArchiveSchema } from "@workspace/shared/events/archive";
import { addOsloDays, convertOsloDateTime, getDayTerm, getOsloDay } from "@workspace/shared/time";
import { formatList } from "@workspace/shared/utils";
import { ConvexError, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { findCompanyByOrgNumber } from "../../companies/helper";
import { insertCompany } from "../../companies/newCompany";
import { withDeleted } from "../../deletions/database";
import { refreshEventStats } from "../../engagement/stats";
import { type ActionCtx, action, internalMutation, type MutationCtx } from "../../functions";
import { parseOrThrow } from "../../lib/validators";
import { findSemester } from "../../semesterPlanning/semesters/helper";
import { insertEventWithOrganizers } from "../helper";
import { archivedAnswers, insertArchivedFeedback } from "./feedback";
import { type ArchiveKind, buildCompanyKey } from "./helper";

const BATCH_SIZE = 10;
const UNRECORDED_TEXT = "Ikke registrert";
export const ARCHIVE_TEXT = "Hentet fra Navets arkiv.";

const archivedCompany = v.object({
	name: v.string(),
	registryName: v.string(),
	orgNumber: v.number(),
	logo: v.id("_storage"),
});

const archivedFeedback = v.object({
	key: v.string(),
	eventStart: v.number(),
	title: v.string(),
	answers: archivedAnswers,
});

const archivedEvent = archivedFeedback.extend({
	companyId: v.id("companies"),
	location: v.optional(v.string()),
	participationLimit: v.optional(v.number()),
	registered: v.optional(v.number()),
	attended: v.optional(v.number()),
	respondents: v.optional(v.number()),
});

const importOutcome = v.union(
	v.literal("added"),
	v.literal("attached"),
	v.literal("kept"),
	v.literal("missing"),
);

export function splitBatches<T>(items: readonly T[]) {
	return Array.from({ length: Math.ceil(items.length / BATCH_SIZE) }, (_, index) =>
		items.slice(index * BATCH_SIZE, (index + 1) * BATCH_SIZE),
	);
}

const getOsloDayRange = (at: number) => ({
	start: convertOsloDateTime(getOsloDay(at), "00:00"),
	end: convertOsloDateTime(addOsloDays(at, 1), "00:00"),
});

async function resolveCompany(ctx: MutationCtx, name: string) {
	const [company, namesake] = await ctx.db
		.query("companies")
		.withIndex("by_name", (q) => q.eq("name", name))
		.take(2);
	return company && !namesake ? company._id : undefined;
}

export const importCompanies = internalMutation({
	args: {
		kind: v.union(v.literal("events"), v.literal("listings")),
		companies: v.array(archivedCompany),
		hosts: v.array(v.string()),
	},
	returns: v.array(v.object({ name: v.string(), companyId: v.id("companies") })),
	handler: async (ctx, { kind, companies, hosts }) => {
		const companyIds = new Map<string, Id<"companies">>();
		for (const { name, registryName, orgNumber, logo } of companies) {
			const registered = await findCompanyByOrgNumber(ctx, orgNumber);
			if (registered) {
				await ctx.storage.delete(logo);
				companyIds.set(name, registered._id);
				continue;
			}
			const companyId = await insertCompany(
				ctx,
				{
					displayName: name,
					registryName,
					orgNumber: String(orgNumber),
					description: `<p>${ARCHIVE_TEXT}</p>`,
					logo,
				},
				buildCompanyKey(kind, orgNumber),
			);
			companyIds.set(name, companyId);
		}
		for (const name of hosts) {
			const companyId = companyIds.get(name) ?? (await resolveCompany(ctx, name));
			if (companyId) companyIds.set(name, companyId);
		}
		const unknown = hosts.filter((name) => !companyIds.has(name));
		if (unknown.length > 0)
			throw new ConvexError(`Fant ikke nøyaktig én bedrift som heter ${formatList(unknown)}.`);
		return [...companyIds].map(([name, companyId]) => ({ name, companyId }));
	},
});

async function resolveArchiveSemester(ctx: MutationCtx, eventStart: number) {
	const { year, term } = getDayTerm(getOsloDay(eventStart));
	const semester = await findSemester(ctx, year, term);
	return (
		semester?._id ??
		(await ctx.db.insert("semesters", {
			year,
			term,
			status: "closed",
			importKey: `${year}-${term}`,
		}))
	);
}

async function findRegisteredEvent(
	ctx: MutationCtx,
	{ eventStart, companyId }: { eventStart: number; companyId: Id<"companies"> },
) {
	const { start, end } = getOsloDayRange(eventStart);
	const events = await ctx.db
		.query("events")
		.withIndex("by_hostingCompany_and_eventStart", (q) =>
			q.eq("hostingCompany", companyId).gte("eventStart", start).lt("eventStart", end),
		)
		.take(10);
	return events.find(({ importKey, published }) => published && importKey === undefined);
}

export async function hasImportKey(
	ctx: MutationCtx,
	table: "events" | "feedbackCampaigns" | "jobListings",
	key: string,
) {
	const row = await withDeleted(ctx)
		.query(table)
		.withIndex("by_importKey", (q) => q.eq("importKey", key))
		.first();
	return row !== null;
}

async function attachFeedback(
	ctx: MutationCtx,
	event: Doc<"events">,
	feedback: Parameters<typeof insertArchivedFeedback>[2],
) {
	return (await insertArchivedFeedback(ctx, event, feedback)) ? "attached" : "kept";
}

async function importEvent(ctx: MutationCtx, entry: typeof archivedEvent.type) {
	const { key, eventStart, title, companyId, registered, attended } = entry;
	if (
		(await hasImportKey(ctx, "events", key)) ||
		(await hasImportKey(ctx, "feedbackCampaigns", key))
	)
		return "kept";
	const registeredEvent = await findRegisteredEvent(ctx, entry);
	if (registeredEvent) return await attachFeedback(ctx, registeredEvent, entry);
	const eventId = await insertEventWithOrganizers(
		ctx,
		{
			title,
			teaser: ARCHIVE_TEXT,
			description: `<p>${ARCHIVE_TEXT}</p>`,
			eventStart,
			registrationOpens: eventStart,
			participationLimit: entry.participationLimit ?? 0,
			location: entry.location ?? UNRECORDED_TEXT,
			language: UNRECORDED_TEXT,
			ageRestriction: UNRECORDED_TEXT,
			externalEvent: false,
			hostingCompany: companyId,
			published: true,
			feedbackEnabled: false,
			remindersEnabled: false,
			semesterId: await resolveArchiveSemester(ctx, eventStart),
			importKey: key,
			importedTurnout: { registered, attended },
		},
		[],
	);
	const event = await ctx.db.get(eventId);
	if (event) await insertArchivedFeedback(ctx, event, entry);
	await refreshEventStats(ctx, eventId);
	return "added";
}

export const importEvents = internalMutation({
	args: { events: v.array(archivedEvent) },
	returns: v.array(importOutcome),
	handler: async (ctx, { events }) => {
		const outcomes: (typeof importOutcome.type)[] = [];
		for (const event of events) outcomes.push(await importEvent(ctx, event));
		return outcomes;
	},
});

export const importFeedback = internalMutation({
	args: { feedback: v.array(archivedFeedback) },
	returns: v.array(importOutcome),
	handler: async (ctx, { feedback }) => {
		const outcomes: (typeof importOutcome.type)[] = [];
		for (const entry of feedback) {
			const { start, end } = getOsloDayRange(entry.eventStart);
			const events = await ctx.db
				.query("events")
				.withIndex("by_eventStart", (q) => q.gte("eventStart", start).lt("eventStart", end))
				.take(50);
			const event = events.find(
				({ title, published }) => published && title.trim() === entry.title,
			);
			if (!event) outcomes.push("missing");
			else if (await hasImportKey(ctx, "feedbackCampaigns", entry.key)) outcomes.push("kept");
			else outcomes.push(await attachFeedback(ctx, event, entry));
		}
		return outcomes;
	},
});

export async function storeCompanies(
	ctx: ActionCtx,
	kind: ArchiveKind,
	companies: readonly ArchivedCompany[],
	hosts: ReadonlySet<string>,
) {
	const logos = await Promise.all(
		companies.map(({ logo }) =>
			ctx.storage.store(
				new Blob([Uint8Array.from(atob(logo), (character) => character.codePointAt(0) ?? 0)], {
					type: "image/png",
				}),
			),
		),
	);
	try {
		const resolved = await ctx.runMutation(internal.events.archive.import.importCompanies, {
			kind,
			companies: companies.map((company, index) => ({
				...company,
				logo: logos[index] as Id<"_storage">,
			})),
			hosts: [...hosts],
		});
		return new Map(resolved.map(({ name, companyId }) => [name, companyId]));
	} catch (error) {
		await Promise.all(logos.map((logo) => ctx.storage.delete(logo)));
		throw error;
	}
}

export const importArchive = action({
	args: { archive: v.any() },
	returns: v.object({
		added: v.number(),
		attached: v.number(),
		kept: v.number(),
		missing: v.array(v.string()),
	}),
	handler: async (ctx, args) => {
		await ctx.runQuery(internal.events.archive.helper.requireAdmin, {});
		const archive = parseOrThrow(eventArchiveSchema, args.archive, "Filen er ugyldig.");
		const entries = [...archive.events, ...archive.feedback];
		if (entries.some(({ eventStart }) => eventStart >= Date.now()))
			throw new ConvexError("Bare arrangementer som er holdt, kan legges i arkivet.");
		const companyIds = await storeCompanies(
			ctx,
			"events",
			archive.companies,
			new Set(archive.events.map(({ company }) => company)),
		);
		const outcomes: (typeof importOutcome.type)[] = [];
		for (const events of splitBatches(archive.events))
			outcomes.push(
				...(await ctx.runMutation(internal.events.archive.import.importEvents, {
					events: events.map(({ company, ...event }) => ({
						...event,
						companyId: companyIds.get(company) as Id<"companies">,
					})),
				})),
			);
		for (const feedback of splitBatches(archive.feedback))
			outcomes.push(
				...(await ctx.runMutation(internal.events.archive.import.importFeedback, { feedback })),
			);
		const countOutcomes = (outcome: typeof importOutcome.type) =>
			outcomes.filter((candidate) => candidate === outcome).length;
		return {
			added: countOutcomes("added"),
			attached: countOutcomes("attached"),
			kept: countOutcomes("kept"),
			missing: entries.filter((_, index) => outcomes[index] === "missing").map(({ key }) => key),
		};
	},
});
