import type { OrganizerRole } from "@workspace/shared/constants";
import {
	type ArchivedPerson,
	organizerArchiveSchema,
} from "@workspace/shared/events/archived-organizers";
import { isUioEmail } from "@workspace/shared/iam";
import { buildNameKey, splitSearchWords } from "@workspace/shared/utils";
import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, requireRole } from "../../auth/accessRights";
import { getUnfilteredWriter } from "../../deletions/database";
import {
	action,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../../functions";
import { findAccountByEmail, findUserAccount, findUsersByEmail } from "../../iam/accounts";
import { parseOrThrow } from "../../lib/validators";
import { formatFullName } from "../../users/names";
import { importedOrganizer } from "../schema";
import { isArchivedEvent, listImportedEvents, splitBatches } from "./helper";

const MAX_NAMESAKES = 100;

const memberMatch = v.union(
	v.object({ kind: v.union(v.literal("email"), v.literal("name")), userId: v.id("users") }),
	v.object({ kind: v.union(v.literal("unsure"), v.literal("unknown")) }),
);
type MemberMatch = typeof memberMatch.type;

const organizerOutcome = v.union(
	v.literal("linked"),
	v.literal("kept"),
	v.literal("unlinked"),
	v.literal("missing"),
);
type OrganizerOutcome = typeof organizerOutcome.type;

const linkedEvent = v.object({ eventKey: v.string(), organizers: v.array(importedOrganizer) });

const hasSharedName = (person: ArchivedPerson, user: Doc<"users">) => {
	const names = new Set(splitSearchWords(person.name).map(buildNameKey));
	return splitSearchWords(formatFullName(user)).some((name) => names.has(buildNameKey(name)));
};

async function matchFullName(ctx: QueryCtx, person: ArchivedPerson): Promise<MemberMatch> {
	const names = splitSearchWords(person.name);
	const lastName = names.at(-1);
	if (!lastName || names.length < 2) return { kind: "unknown" };
	const searches = await Promise.all([
		ctx.db
			.query("users")
			.withSearchIndex("search_lastName", (q) => q.search("lastName", lastName))
			.take(MAX_NAMESAKES),
		ctx.db
			.query("users")
			.withSearchIndex("search_firstName", (q) => q.search("firstName", lastName))
			.take(MAX_NAMESAKES),
	]);
	if (searches.some(({ length }) => length === MAX_NAMESAKES)) return { kind: "unsure" };
	const candidates = new Map(searches.flat().map((user) => [user._id, user]));
	const nameKey = buildNameKey(person.name);
	const [namesake, otherNamesake] = [...candidates.values()].filter(
		(user) => !user.deleted && buildNameKey(formatFullName(user)) === nameKey,
	);
	if (!namesake) return { kind: "unknown" };
	const account = await findUserAccount(ctx, namesake._id, namesake.email);
	const hasOtherUioEmail =
		person.emails.some(isUioEmail) && isUioEmail(account?.uioEmail ?? namesake.email);
	return otherNamesake || hasOtherUioEmail
		? { kind: "unsure" }
		: { kind: "name", userId: namesake._id };
}

async function matchMember(ctx: QueryCtx, person: ArchivedPerson): Promise<MemberMatch> {
	const [accounts, emailUsers] = await Promise.all([
		Promise.all(person.emails.map((email) => findAccountByEmail(ctx, email))),
		findUsersByEmail(ctx, person.emails),
	]);
	const accountUserIds = new Set(accounts.flatMap((account) => account?.userId ?? []));
	const userIds =
		accountUserIds.size > 0 ? accountUserIds : new Set(emailUsers.map(({ _id }) => _id));
	const [userId, otherUserId] = userIds;
	if (!userId) return await matchFullName(ctx, person);
	const user = await ctx.db.get(userId);
	return user && !otherUserId && hasSharedName(person, user)
		? { kind: "email", userId }
		: { kind: "unsure" };
}

function excludeNamesakes(
	people: readonly ArchivedPerson[],
	matches: readonly MemberMatch[],
): MemberMatch[] {
	const nameKeys = people.map(({ name }) => buildNameKey(name));
	const userIds = matches.map((match) => ("userId" in match ? match.userId : null));
	return matches.map((match, index) => {
		if (match.kind !== "name") return match;
		const isShared = people.some(
			(_, namesakeIndex) =>
				namesakeIndex !== index &&
				(nameKeys[namesakeIndex] === nameKeys[index] || userIds[namesakeIndex] === match.userId),
		);
		return isShared ? { kind: "unsure" } : match;
	});
}

const buildOrganizerKey = (organizers: readonly (typeof importedOrganizer.type)[] = []) =>
	organizers.map(({ userId, role }) => `${userId}:${role}`).join();

async function hasRegisteredOrganizers(ctx: QueryCtx, eventId: Id<"events">) {
	const organizer = await ctx.db
		.query("eventOrganizers")
		.withIndex("by_eventId", (q) => q.eq("eventId", eventId))
		.first();
	return organizer !== null;
}

async function linkEventOrganizers(
	ctx: MutationCtx,
	{ eventKey, organizers }: typeof linkedEvent.type,
): Promise<OrganizerOutcome> {
	const event = await ctx.db
		.query("events")
		.withIndex("by_importKey", (q) => q.eq("importKey", eventKey))
		.first();
	if (!event || !isArchivedEvent(event)) return "missing";
	if (await hasRegisteredOrganizers(ctx, event._id)) return "kept";
	const isLinked = organizers.length > 0;
	if (buildOrganizerKey(event.importedOrganizers) === buildOrganizerKey(organizers))
		return isLinked ? "kept" : "unlinked";
	await ctx.db.patch(event._id, { importedOrganizers: isLinked ? organizers : undefined });
	return isLinked ? "linked" : "unlinked";
}

export const matchMembers = internalQuery({
	args: {
		people: v.array(v.object({ key: v.string(), name: v.string(), emails: v.array(v.string()) })),
	},
	returns: v.array(memberMatch),
	handler: async (ctx, { people }) =>
		await Promise.all(people.map((person) => matchMember(ctx, person))),
});

export const linkOrganizers = internalMutation({
	args: { events: v.array(linkedEvent) },
	returns: v.array(organizerOutcome),
	handler: async (ctx, { events }) => {
		const outcomes: OrganizerOutcome[] = [];
		for (const event of events) outcomes.push(await linkEventOrganizers(ctx, event));
		return outcomes;
	},
});

export async function loadImportedOrganizers(
	ctx: QueryCtx,
	{ importedOrganizers = [] }: Pick<Doc<"events">, "importedOrganizers">,
) {
	return await Promise.all(
		importedOrganizers.map(async ({ userId, role }) => {
			const user = await ctx.db.get(userId);
			return { userId, role, name: user ? formatFullName(user) : "Ukjent ansvarlig" };
		}),
	);
}

export const countLinkedEvents = query({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const events = await listImportedEvents(ctx);
		return events.filter(({ importedOrganizers }) => importedOrganizers).length;
	},
});

export const importOrganizers = action({
	args: { archive: v.any() },
	returns: v.object({
		linked: v.number(),
		kept: v.number(),
		unlinked: v.number(),
		missing: v.array(v.string()),
		members: v.number(),
		unknownMembers: v.number(),
		nameMatches: v.array(v.string()),
		unsureMembers: v.array(v.string()),
	}),
	handler: async (ctx, args) => {
		await ctx.runQuery(internal.events.archive.helper.requireAdmin, {});
		const archive = parseOrThrow(organizerArchiveSchema, args.archive, "Filen er ugyldig.");
		const memberMatches: MemberMatch[] = [];
		for (const people of splitBatches(archive.people))
			memberMatches.push(
				...(await ctx.runQuery(internal.events.archive.organizers.matchMembers, { people })),
			);
		const matches = excludeNamesakes(archive.people, memberMatches);
		const matchByKey = new Map(archive.people.map(({ key }, index) => [key, matches[index]]));
		const events = archive.events.map(({ eventKey, organizers }) => {
			const roles = new Map<Id<"users">, OrganizerRole>();
			for (const { personKey, role } of organizers) {
				const match = matchByKey.get(personKey);
				if (!match || !("userId" in match)) continue;
				if (role === "hovedansvarlig" || !roles.has(match.userId)) roles.set(match.userId, role);
			}
			return { eventKey, organizers: [...roles].map(([userId, role]) => ({ userId, role })) };
		});
		const outcomes: OrganizerOutcome[] = [];
		for (const batch of splitBatches(events))
			outcomes.push(
				...(await ctx.runMutation(internal.events.archive.organizers.linkOrganizers, {
					events: batch,
				})),
			);
		const countOutcomes = (outcome: OrganizerOutcome) =>
			outcomes.filter((candidate) => candidate === outcome).length;
		const listMembers = (kind: MemberMatch["kind"]) =>
			archive.people.flatMap(({ name }, index) => (matches[index]?.kind === kind ? [name] : []));
		const nameMatches = listMembers("name");
		return {
			linked: countOutcomes("linked"),
			kept: countOutcomes("kept"),
			unlinked: countOutcomes("unlinked"),
			missing: events
				.filter((_, index) => outcomes[index] === "missing")
				.map(({ eventKey }) => eventKey),
			members: listMembers("email").length + nameMatches.length,
			unknownMembers: listMembers("unknown").length,
			nameMatches,
			unsureMembers: listMembers("unsure"),
		};
	},
});

export const removeOrganizers = mutation({
	args: {},
	returns: v.number(),
	handler: async (ctx) => {
		await requireRole(ctx, adminRoles);
		const events = await listImportedEvents(ctx);
		const linkedEvents = events.filter(({ importedOrganizers }) => importedOrganizers);
		for (const { _id } of linkedEvents)
			await getUnfilteredWriter(ctx).patch(_id, { importedOrganizers: undefined });
		return linkedEvents.length;
	},
});
