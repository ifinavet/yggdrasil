import { CONTACT_FIELDS, CONTACT_LABELS } from "@workspace/shared/organization/contact";
import { groupSchema } from "@workspace/shared/organization/group";
import { positionSchema } from "@workspace/shared/organization/position";
import { getBoardTermEnd } from "@workspace/shared/organization/term";
import { formatDay } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { adminRoles, getAssignedAccessRole, isAdmin, isSuperAdmin } from "../../auth/accessRights";
import { getCurrentUserOrThrow } from "../../auth/currentUser";
import type { MutationCtx, QueryCtx } from "../../functions";
import { formatFullName } from "../../users/names";
import { MAX_INTERNAL_GROUPS } from "../../users/organization/groups";
import { loadHeldPosition } from "../../users/organization/heldPosition";
import { findCallerInternal, findInternalByUser } from "../../users/organization/helper";
import { findGroupName } from "../../users/organization/membership";
import { MAX_BOARD_POSITIONS } from "../../users/organization/positions";
import {
	type Action,
	allowInternals,
	buildDeletionUndo,
	buildTextInput,
	dateInput,
	defineAction,
	getChange,
	listValues,
	requireNameMatch,
} from "./define";
import { findInternal } from "./targets";

const ORGANIZATION_PATH = "/organization";
const GROUPS_PATH = `${ORGANIZATION_PATH}?tab=groups`;
const POSITIONS_PATH = `${ORGANIZATION_PATH}?tab=positions`;
const NO_GROUP = "Ingen gruppe";
const NO_LEADER = "Ingen leder";
const EMPTY_VALUE = "Ingen";

const { contact, groups, mutations, positions } = api.users.organization;

const personInput = buildTextInput(100).describe("Navnet på den interne.");
const groupInput = buildTextInput(100).describe("Navnet på gruppen.");
const groupNameInput = z.string().trim().pipe(groupSchema.shape.name);
const descriptionInput = groupSchema.shape.description;
const groupEmailInput = groupSchema.shape.email.describe(
	"Fellesadressen til gruppen, som slutter på @ifinavet.no.",
);
const positionInput = buildTextInput(100).describe("Navnet på vervet.");
const positionNameInput = z.string().trim().pipe(positionSchema.shape.name);
const positionEmailInput = z
	.string()
	.trim()
	.pipe(positionSchema.shape.email)
	.describe("Fellesadressen til vervet.");

const getOptionalChange = (label: string, from: string | undefined, to: string | undefined) =>
	(from || "") === (to || "") ? [] : [{ label, from: from || EMPTY_VALUE, to: to || EMPTY_VALUE }];

async function loadMember(ctx: QueryCtx, name: string) {
	const { userId, name: fullName } = await findInternal(ctx, name);
	const member = await findInternalByUser(ctx, userId);
	if (!member) throw new ConvexError("Fant ingen interne med det navnet.");
	return { member, name: fullName };
}

async function loadCaller(ctx: MutationCtx) {
	const member = await findCallerInternal(ctx, (await getCurrentUserOrThrow(ctx))._id);
	if (!member) throw new ConvexError("Brukeren er ikke registrert som intern i Bifrost.");
	return { member, name: "deg selv" };
}

const isCaller = async (ctx: QueryCtx, { userId }: Doc<"internals">) =>
	userId === (await getCurrentUserOrThrow(ctx))._id;

async function findGroup(ctx: QueryCtx, name: string) {
	const internalGroups = await ctx.db.query("internalGroups").take(MAX_INTERNAL_GROUPS);
	return requireNameMatch(
		internalGroups,
		(group) => group.name,
		name,
		`Fant ikke gruppen. Gruppene er ${internalGroups.map((group) => group.name).join(", ") || "tomme"}.`,
	);
}

async function findPosition(ctx: QueryCtx, name: string) {
	const boardPositions = await ctx.db
		.query("boardPositions")
		.withIndex("by_rank")
		.take(MAX_BOARD_POSITIONS);
	return requireNameMatch(
		boardPositions,
		(position) => position.name,
		name,
		`Fant ikke vervet. Vervene er ${boardPositions.map((position) => position.name).join(", ") || "tomme"}.`,
	);
}

export const updateContact: Action = defineAction({
	isPrivate: true,
	description:
		"Endre kontaktinformasjonen til brukeren selv eller en annen intern. Bare administratorer kan endre den for andre. phone = telefon, birthDate = fødselsdato som ÅÅÅÅ-MM-DD, privateEmail = privat e-post, cardNumber = nummeret på studentkortet.",
	input: z.object({
		person: personInput.optional().describe("Navnet på den interne. Utelat for brukeren selv."),
		field: z.enum(CONTACT_FIELDS),
		value: buildTextInput(254),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { person, field, value }) => {
		const { member, name } = person ? await loadMember(ctx, person) : await loadCaller(ctx);
		return {
			title: `Endre kontaktinformasjonen til ${name}`,
			changes:
				member.contact?.[field] === value ? [] : [{ label: CONTACT_LABELS[field], to: value }],
			path: ORGANIZATION_PATH,
			save: () => ctx.runMutation(contact.save, { memberId: member._id, field, value }),
		};
	},
});

export const setGroup: Action = defineAction({
	description: "Flytt en intern til en gruppe, eller ta personen ut av gruppen den er i.",
	input: z.object({
		person: personInput,
		group: groupInput.optional().describe("Navnet på den nye gruppen. Utelat for ingen gruppe."),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const { member, name } = await loadMember(ctx, input.person);
		const group = input.group ? (await findGroup(ctx, input.group)).name : "";
		return {
			title: `Bytt gruppe for ${name}`,
			changes: getChange(
				"Gruppe",
				(await findGroupName(ctx, member)) || NO_GROUP,
				group || NO_GROUP,
			),
			path: ORGANIZATION_PATH,
			save: () => ctx.runMutation(mutations.updateInternal, { id: member._id, group }),
		};
	},
});

export const createGroup: Action = defineAction({
	description: "Opprett en gruppe for de interne.",
	input: z.object({
		name: groupNameInput,
		description: descriptionInput.default(""),
		email: groupEmailInput.optional(),
		leader: personInput.optional().describe("Navnet på den interne som leder gruppen."),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, { name, description, email, ...input }) => {
		const leader = input.leader ? await findInternal(ctx, input.leader) : undefined;
		return {
			title: "Ny gruppe",
			changes: listValues({
				Navn: name,
				Beskrivelse: description,
				"E-post": email,
				Leder: leader?.name,
			}),
			path: GROUPS_PATH,
			save: () =>
				ctx.runMutation(groups.save, { name, description, email, leader: leader?.userId }),
		};
	},
});

export const updateGroup: Action = defineAction({
	description:
		"Endre navn, beskrivelse, fellesadresse eller leder på en gruppe. Ta bare med det som skal endres.",
	input: z.object({
		group: groupInput,
		name: groupNameInput.optional(),
		description: descriptionInput.optional(),
		email: groupEmailInput.optional(),
		leader: z
			.string()
			.trim()
			.max(100)
			.optional()
			.describe("Navnet på den nye lederen. Tom tekst for ingen leder."),
	}),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const group = await findGroup(ctx, input.group);
		const { name = group.name, description = group.description, email = group.email } = input;
		const currentLeader = group.leader ? await ctx.db.get(group.leader) : null;
		const currentLeaderName = currentLeader ? formatFullName(currentLeader) : NO_LEADER;
		const leader = input.leader ? await findInternal(ctx, input.leader) : undefined;
		const leaderName = input.leader === undefined ? currentLeaderName : (leader?.name ?? NO_LEADER);
		return {
			title: `Endre gruppen ${group.name}`,
			changes: [
				...getChange("Navn", group.name, name),
				...getOptionalChange("Beskrivelse", group.description, description),
				...getOptionalChange("E-post", group.email, email),
				...getChange("Leder", currentLeaderName, leaderName),
			],
			path: GROUPS_PATH,
			save: () =>
				ctx.runMutation(groups.save, {
					groupId: group._id,
					name,
					description,
					email,
					leader: input.leader === undefined ? undefined : (leader?.userId ?? null),
				}),
		};
	},
});

export const removeGroup: Action = defineAction({
	destructiveLabel: "Slett",
	description: "Slett en gruppe. Den kan ikke ha medlemmer, leder eller søkere.",
	input: z.object({ group: groupInput }),
	isAllowed: isAdmin,
	plan: async (ctx, input) => {
		const group = await findGroup(ctx, input.group);
		return {
			title: "Slett gruppe",
			changes: listValues({ Gruppe: group.name, Beskrivelse: group.description }),
			path: GROUPS_PATH,
			saveWithUndo: async () =>
				buildDeletionUndo(await ctx.runMutation(groups.remove, { groupId: group._id })),
		};
	},
});

async function requireHolder(ctx: QueryCtx, name: string, position?: Doc<"boardPositions">) {
	const holder = await loadMember(ctx, name);
	const { positionId } = holder.member;
	if (!positionId || (position && positionId !== position._id))
		throw new ConvexError(`${holder.name} har ikke ${position ? "det vervet" : "noe verv"}.`);
	return holder;
}

async function listOtherHolders(
	ctx: QueryCtx,
	position: Doc<"boardPositions">,
	memberIds: readonly (Id<"internals"> | undefined)[],
) {
	const holders = await ctx.db
		.query("internals")
		.withIndex("by_positionId", (q) => q.eq("positionId", position._id))
		.collect();
	const users = await Promise.all(
		holders.filter(({ _id }) => !memberIds.includes(_id)).map(({ userId }) => ctx.db.get(userId)),
	);
	return users.flatMap((user) => (user ? [formatFullName(user)] : []));
}

export const assignPosition: Action = defineAction({
	description:
		"Gi en intern et verv i styret, eller bytt vervet personen har. Personen får tilgang som administrator hvis den ikke har det fra før. Tar personen over etter noen, oppgir du hvem i replaces. Den som går av, blir vanlig intern. Går brukeren selv av, beholder brukeren tilgangen sin.",
	input: z.object({
		person: personInput,
		position: positionInput,
		replaces: personInput.optional().describe("Navnet på den som har vervet nå og går av."),
		group: groupInput
			.optional()
			.describe("Gruppen personen skal være i. Uten den arves gruppen til den som går av."),
		termEndsOn: dateInput
			.optional()
			.describe("Datoen vervet varer til, som ÅÅÅÅ-MM-DD. Utelat for et vanlig styreår."),
	}),
	isAllowed: isSuperAdmin,
	plan: async (ctx, input) => {
		const position = await findPosition(ctx, input.position);
		const { member, name } = await loadMember(ctx, input.person);
		const holder = input.replaces && (await requireHolder(ctx, input.replaces, position));
		if (holder && holder.member._id === member._id)
			throw new ConvexError(`${name} har allerede vervet.`);
		const groupSource = holder ? holder.member : member;
		const group = input.group
			? (await findGroup(ctx, input.group)).name
			: await findGroupName(ctx, groupSource);
		const role = await getAssignedAccessRole(ctx, member.userId);
		const hasAdminAccess = role !== null && adminRoles.includes(role);
		const currentPosition = await loadHeldPosition(ctx, member);
		const otherHolders = await listOtherHolders(ctx, position, [
			member._id,
			holder ? holder.member._id : undefined,
		]);
		const isKept = member.positionId !== undefined && !holder;
		const termEnd = input.termEndsOn ?? (isKept ? member.termEndsOn : getBoardTermEnd(Date.now()));
		const changes = [
			...getChange("Verv", currentPosition.name, position.name),
			...getChange("Gruppe", (await findGroupName(ctx, member)) || NO_GROUP, group || NO_GROUP),
			...getChange(
				"Varer til",
				member.termEndsOn && formatDay(member.termEndsOn, "long"),
				termEnd && formatDay(termEnd, "long"),
			),
			...listValues({
				Tilgang: hasAdminAccess ? undefined : "Blir administrator i Bifrost",
				"Går av": holder
					? `${holder.name}, som ${(await isCaller(ctx, holder.member)) ? "beholder tilgangen sin" : "blir vanlig intern"}`
					: undefined,
			}),
		];
		return {
			title: `Gi ${name} vervet ${position.name}`,
			changes: [
				...changes,
				...(changes.length > 0
					? listValues({ "Har også vervet": otherHolders.join(", ") || undefined })
					: []),
			],
			path: ORGANIZATION_PATH,
			save: () =>
				ctx.runMutation(mutations.upsertBoardMember, {
					id: holder ? holder.member._id : member._id,
					userId: member.userId,
					position: position.name,
					group,
					role: role ?? "internal",
					termEndsOn: input.termEndsOn,
				}),
		};
	},
});

export const vacatePosition: Action = defineAction({
	destructiveLabel: "Fjern vervet",
	description:
		"Fjern vervet fra en intern som går av uten at noen tar over. Personen blir vanlig intern og mister tilgangen som administrator. Går brukeren selv av, beholder brukeren tilgangen sin.",
	input: z.object({ person: personInput }),
	isAllowed: isSuperAdmin,
	plan: async (ctx, { person }) => {
		const { member, name } = await requireHolder(ctx, person);
		return {
			title: `Fjern vervet til ${name}`,
			changes: listValues({
				Verv: (await loadHeldPosition(ctx, member)).name,
				Etterpå: (await isCaller(ctx, member))
					? "Intern uten gruppe, men med samme tilgang som nå"
					: "Vanlig intern uten gruppe",
			}),
			path: ORGANIZATION_PATH,
			save: () => ctx.runMutation(mutations.vacatePosition, { id: member._id }),
		};
	},
});

export const createPosition: Action = defineAction({
	description: "Opprett et nytt verv i styret.",
	input: z.object({ name: positionNameInput, email: positionEmailInput.optional() }),
	isAllowed: isSuperAdmin,
	plan: (ctx, { name, email }) => ({
		title: "Nytt verv",
		changes: listValues({ Navn: name, "E-post": email }),
		path: POSITIONS_PATH,
		save: () => ctx.runMutation(positions.save, { name, email: email ?? "" }),
	}),
});

export const updatePosition: Action = defineAction({
	description: "Endre navnet eller fellesadressen til et verv. Ta bare med det som skal endres.",
	input: z.object({
		position: positionInput,
		name: positionNameInput.optional(),
		email: positionEmailInput.optional(),
	}),
	isAllowed: isSuperAdmin,
	plan: async (ctx, input) => {
		const position = await findPosition(ctx, input.position);
		const { name = position.name, email = position.email } = input;
		return {
			title: `Endre vervet ${position.name}`,
			changes: [
				...getChange("Navn", position.name, name),
				...getOptionalChange("E-post", position.email, email),
			],
			path: POSITIONS_PATH,
			save: () =>
				ctx.runMutation(positions.save, {
					positionId: position._id,
					name,
					email: email ?? "",
				}),
		};
	},
});

export const removePosition: Action = defineAction({
	destructiveLabel: "Slett",
	description: "Slett et verv som ingen har.",
	input: z.object({ position: positionInput }),
	isAllowed: isSuperAdmin,
	plan: async (ctx, input) => {
		const position = await findPosition(ctx, input.position);
		return {
			title: "Slett verv",
			changes: listValues({ Verv: position.name, "E-post": position.email }),
			path: POSITIONS_PATH,
			saveWithUndo: async () =>
				buildDeletionUndo(await ctx.runMutation(positions.remove, { positionId: position._id })),
		};
	},
});
