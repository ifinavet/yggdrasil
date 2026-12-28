import { archivedMeetingsSchema, MAX_ARCHIVED_MEETINGS } from "@workspace/shared/board-meetings";
import { docUrl } from "@workspace/shared/constants";
import { osloToday } from "@workspace/shared/time";
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../functions";
import { accountForEmail, usersWithEmail } from "../iam/accounts";
import { parseOrThrow } from "../lib/validators";
import { requireBoard } from "./access";
import { archiveFields, type Person } from "./schema";
import { secretaryNames } from "./secretaries";

const archivedRow = v.object({
	_id: v.id("boardMeetingArchive"),
	date: v.string(),
	secretary: v.optional(v.string()),
	chair: v.optional(v.string()),
	name: v.optional(v.string()),
	docUrl: v.string(),
});

const pastedFields = {
	...archiveFields,
	secretaries: v.optional(v.array(v.string())),
	chairs: v.optional(v.array(v.string())),
};

const listPeople = new Intl.ListFormat("nb", { type: "conjunction" });

async function toRows(ctx: QueryCtx, meetings: readonly Doc<"boardMeetingArchive">[]) {
	const people = meetings.flatMap(({ secretaries = [], chairs = [] }) => [
		...secretaries,
		...chairs,
	]);
	const names = await secretaryNames(
		ctx,
		[],
		people.flatMap((person) => ("userId" in person ? person.userId : [])),
	);
	const label = (group: readonly Person[] = []) =>
		listPeople.format(
			group.flatMap((person) =>
				"userId" in person ? (names.get(person.userId) ?? []) : person.name,
			),
		) || undefined;
	return meetings.map(({ _id, date, docId, name, secretaries, chairs }) => ({
		_id,
		date,
		name,
		secretary: label(secretaries),
		chair: label(chairs),
		docUrl: docUrl(docId),
	}));
}

async function userWithEmail(ctx: QueryCtx, email: string) {
	const account = await accountForEmail(ctx, email);
	return account?.userId ?? (await usersWithEmail(ctx, [email]))[0]?._id;
}

async function personFinder(ctx: QueryCtx, people: readonly string[]) {
	const emails = [...new Set(people.filter((person) => person.includes("@")))];
	const users = new Map<string, Person>();
	for (const email of emails) {
		const userId = await userWithEmail(ctx, email);
		if (!userId) throw new ConvexError(`Fant ingen bruker med e-posten ${email}.`);
		users.set(email, { userId });
	}
	return (person: string) => users.get(person) ?? { name: person };
}

async function newestFirst(ctx: QueryCtx) {
	return await ctx.db
		.query("boardMeetingArchive")
		.withIndex("by_date")
		.order("desc")
		.take(MAX_ARCHIVED_MEETINGS);
}

export async function latestArchived(ctx: QueryCtx) {
	return await ctx.db.query("boardMeetingArchive").withIndex("by_date").order("desc").first();
}

export const list = query({
	args: {},
	returns: v.array(archivedRow),
	handler: async (ctx) => {
		await requireBoard(ctx);
		return await toRows(ctx, await newestFirst(ctx));
	},
});

export const get = query({
	args: { archiveId: v.string() },
	returns: v.union(v.null(), archivedRow),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const archiveId = ctx.db.normalizeId("boardMeetingArchive", args.archiveId);
		const meeting = archiveId && (await ctx.db.get(archiveId));
		return meeting ? ((await toRows(ctx, [meeting]))[0] ?? null) : null;
	},
});

export const add = mutation({
	args: { meetings: v.array(v.object(pastedFields)) },
	returns: v.object({ added: v.number(), updated: v.number() }),
	handler: async (ctx, args) => {
		await requireBoard(ctx);
		const meetings = parseOrThrow(archivedMeetingsSchema, args.meetings, "Møtene er ugyldige.");
		const today = osloToday(Date.now());
		if (meetings.some(({ date }) => date >= today))
			throw new ConvexError("Bare møter som er holdt, kan legges i arkivet.");
		const stored = new Map((await newestFirst(ctx)).map(({ _id, docId }) => [docId, _id]));
		const latest = new Map(meetings.map((meeting) => [meeting.docId, meeting]));
		const added = [...latest.keys()].filter((docId) => !stored.has(docId)).length;
		if (stored.size + added > MAX_ARCHIVED_MEETINGS)
			throw new ConvexError(`Arkivet har plass til ${MAX_ARCHIVED_MEETINGS} møter.`);

		const findPerson = await personFinder(
			ctx,
			meetings.flatMap(({ secretaries = [], chairs = [] }) => [...secretaries, ...chairs]),
		);
		await Promise.all(
			[...latest].map(([docId, pasted]) => {
				const meeting = {
					...pasted,
					secretaries: pasted.secretaries?.map(findPerson),
					chairs: pasted.chairs?.map(findPerson),
				};
				const archiveId = stored.get(docId);
				return archiveId
					? ctx.db.replace(archiveId, meeting)
					: ctx.db.insert("boardMeetingArchive", meeting);
			}),
		);
		return { added, updated: latest.size - added };
	},
});
