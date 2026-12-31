import { STUDY_PROGRAMS } from "@workspace/shared/constants";
import { localIdentity } from "@workspace/shared/local";
import { DEPUTY_LEADER, LEADER } from "@workspace/shared/organization/position";
import { getBoardTermEnd } from "@workspace/shared/organization/term";
import { HOUR_MS } from "@workspace/shared/time";
import type { Doc, Id } from "../_generated/dataModel";
import type { AccessRole } from "../auth/accessRights";
import { findUserByExternalId } from "../auth/currentUser";
import { purge, withDeleted } from "../deletions/database";
import { internalMutation, type MutationCtx } from "../functions";
import { requireLocalDeployment } from "../products/localSeed";
import { requirePositionByName } from "../users/organization/heldPosition";
import { requireGroupByName } from "../users/organization/membership";
import { findStudentByUser } from "../users/students/helper";
import { runJob, STALLED_MESSAGE } from "./jobs";

const SEED_PREFIX = "seed-iam-";
const MAX_ROWS = 500;

const BOARD_POSITIONS = [
	DEPUTY_LEADER,
	"Arrangementsansvarlig",
	"Promoteringsansvarlig",
	"Bedriftskontakt",
	"Studentkontakt",
	"Økonomiansvarlig",
	"Organiseringsansvarlig",
	"Webansvarlig",
	"Koordinator",
];
const GROUPS = ["Bedrift", "Arrangement", "Kommunikasjon", "Webgruppen", "Økonomi"];
const FIRST_NAMES = ["Ada", "Birk", "Åse", "David", "Eline", "Filip", "Guro", "Hedda", "Iver"];
const LAST_NAMES = ["Lund", "Solheim", "Ødegård", "Eik", "Christoffersen Lindqvist"];
const MEMBERS = 26;

type Person = Readonly<{ firstName: string; lastName: string; workspace: string; uio?: string }>;
type Account = Partial<Doc<"memberAccounts">> & Pick<Doc<"memberAccounts">, "stage" | "google">;

function buildWorkspaceEmail(person: Person) {
	return `${person.workspace}@ifinavet.no`;
}

async function insertUser(ctx: MutationCtx, person: Person, email: string) {
	return await ctx.db.insert("users", {
		externalId: `${SEED_PREFIX}${person.workspace}`,
		firstName: person.firstName,
		lastName: person.lastName,
		email,
		image: "",
		locked: false,
	});
}

async function insertAccount(
	ctx: MutationCtx,
	person: Person,
	group: string,
	fields: Account,
	updatedAt: number,
) {
	return await ctx.db.insert("memberAccounts", {
		workspaceEmail: buildWorkspaceEmail(person),
		uioEmail: person.uio,
		...(!fields.userId && { firstName: person.firstName, lastName: person.lastName }),
		...(await requireGroupByName(ctx, group)),
		updatedAt,
		...fields,
	});
}

async function insertInternal(
	ctx: MutationCtx,
	person: Person,
	group: string,
	role: AccessRole,
	internalFields: Partial<Doc<"internals">> = {},
) {
	const userId = await insertUser(ctx, person, buildWorkspaceEmail(person));
	await ctx.db.insert("internals", {
		userId,
		...(await requireGroupByName(ctx, group)),
		...internalFields,
	});
	await ctx.db.insert("accessRights", { userId, role });
	return userId;
}

function seedContact(index: number): Doc<"internals">["contact"] {
	if (index % 9 === 8) return undefined;
	return {
		phone: index % 7 === 3 ? undefined : `+47000${String(index).padStart(5, "0")}`,
		birthDate: `${1998 + (index % 8)}-${String(1 + (index % 12)).padStart(2, "0")}-15`,
		privateEmail:
			index === 4 ? `${"langt.navn.".repeat(5)}@privat.example` : `p${index}@privat.example`,
		cardNumber: index % 4 === 1 ? undefined : `UBO ${String(index).padStart(7, "0")}`,
	};
}

async function insertMembers(ctx: MutationCtx, updatedAt: number) {
	for (let index = 0; index < MEMBERS; index++) {
		const position = BOARD_POSITIONS[index];
		const group = GROUPS[index % GROUPS.length] ?? "";
		const person = {
			firstName: FIRST_NAMES[index % FIRST_NAMES.length] ?? "",
			lastName: LAST_NAMES[index % LAST_NAMES.length] ?? "",
			workspace: `medlem.${index}`,
			uio: `medlem${index}@uio.no`,
		};
		const userId = await insertInternal(ctx, person, group, position ? "admin" : "internal", {
			contact: seedContact(index),
			...(position && {
				...(await requirePositionByName(ctx, position)),
				termStartsOn: index % 4 === 3 ? undefined : "2026-01-15",
				termEndsOn: index % 4 === 3 ? undefined : getBoardTermEnd(Date.now()),
			}),
		});
		if (index % 5 !== 2) {
			await ctx.db.insert("students", {
				userId,
				studyProgram: STUDY_PROGRAMS[index % STUDY_PROGRAMS.length] ?? "",
				year: 1 + (index % 5),
				degree: "Bachelor",
			});
		}
		await insertAccount(
			ctx,
			person,
			group,
			{ userId, stage: "active", google: "created", welcomeSentAt: updatedAt },
			updatedAt,
		);
	}
	const developer = await findUserByExternalId(ctx, localIdentity.subject);
	if (developer) {
		await ctx.db.insert("internals", {
			userId: developer._id,
			...(await requireGroupByName(ctx, "Webgruppen")),
		});
	}
}

async function insertGroups(ctx: MutationCtx) {
	const existing = await ctx.db.query("internalGroups").take(MAX_ROWS);
	const names = new Set(existing.map(({ name }) => name));
	for (const name of GROUPS) {
		if (!names.has(name)) await ctx.db.insert("internalGroups", { name, description: "" });
	}
}

async function insertPositions(ctx: MutationCtx) {
	const existing = await ctx.db.query("boardPositions").take(MAX_ROWS);
	const names = new Set(existing.map(({ name }) => name));
	for (const [index, name] of [LEADER, ...BOARD_POSITIONS].entries()) {
		if (names.has(name)) continue;
		await ctx.db.insert("boardPositions", {
			name,
			email: name === LEADER ? "leder@ifinavet.no" : undefined,
			rank: index + 1,
		});
	}
}

async function clear(ctx: MutationCtx) {
	const tables = ["memberAccounts", "accessDrift", "accessDriftIgnores"] as const;
	for (const table of tables) {
		const rows = await ctx.db.query(table).take(MAX_ROWS);
		await Promise.all(rows.map((row) => ctx.db.delete(row._id)));
	}
	const internals = await withDeleted(ctx).query("internals").take(MAX_ROWS);
	await Promise.all(internals.map((row) => purge(ctx, row._id)));
	const users = await ctx.db.query("users").take(MAX_ROWS * 4);
	const seeded = users.filter((user) => user.externalId?.startsWith("seed-"));
	for (const user of seeded) {
		const rights = await withDeleted(ctx)
			.query("accessRights")
			.withIndex("by_userId", (q) => q.eq("userId", user._id))
			.take(10);
		await Promise.all(rights.map((row) => purge(ctx, row._id)));
		const student = await findStudentByUser(ctx, user._id);
		if (student) await ctx.db.delete(student._id);
		await ctx.db.delete(user._id);
	}
}

export const seed = internalMutation({
	args: {},
	handler: async (ctx) => {
		requireLocalDeployment();
		await clear(ctx);
		await insertGroups(ctx);
		await insertPositions(ctx);
		const now = Date.now();
		const welcomed = now - 30 * 24 * HOUR_MS;

		const insertActiveMember = async (
			person: Person,
			group: string,
			fields: Account,
			position?: string,
		) => {
			const userId = await insertInternal(
				ctx,
				person,
				group,
				position ? "admin" : "internal",
				position
					? {
							...(await requirePositionByName(ctx, position)),
							termStartsOn: "2026-01-15",
							termEndsOn: getBoardTermEnd(now),
						}
					: {},
			);
			return insertAccount(ctx, person, group, { userId, ...fields }, welcomed);
		};

		await insertActiveMember(
			{ firstName: "Ingrid", lastName: "Berg", workspace: "ingrid.berg", uio: "ingberg@uio.no" },
			"Bedrift",
			{
				stage: "active",
				google: "existing",
				googleUserId: "google-ingrid.berg@ifinavet.no",
				slackUserId: "U002",
				welcomeSentAt: welcomed,
			},
			LEADER,
		);
		await insertActiveMember(
			{ firstName: "Jonas", lastName: "Lie", workspace: "jonas.lie", uio: "jonasli@uio.no" },
			"Bedrift",
			{ stage: "active", google: "created", welcomeSentAt: welcomed },
		);
		await insertActiveMember(
			{ firstName: "Sara", lastName: "Holm", workspace: "sara.holm", uio: "saraho@uio.no" },
			"Arrangement",
			{ stage: "active", google: "created", slackUserId: "U004", welcomeSentAt: welcomed },
		);
		await insertActiveMember(
			{ firstName: "Nora", lastName: "Vik", workspace: "nora.vik", uio: "noravi@uio.no" },
			"Kommunikasjon",
			{ stage: "active", google: "created", lastError: STALLED_MESSAGE },
		);
		await insertInternal(
			ctx,
			{ firstName: "Eirik", lastName: "Sand", workspace: "eirik.sand" },
			"Webgruppen",
			"internal",
		);

		await ctx.db.insert("accessDrift", {
			kind: "google_without_member",
			email: "tuva.berge@ifinavet.no",
			name: "Tuva Berge",
			detectedAt: now,
		});
		await insertMembers(ctx, welcomed);

		const pendingProvisionIds: Id<"memberAccounts">[] = [
			await insertAccount(
				ctx,
				{ firstName: "Emma", lastName: "Dahl", workspace: "emma.dahl", uio: "emmada@uio.no" },
				"Bedrift",
				{ stage: "onboarding", google: "pending" },
				now,
			),
			await insertAccount(
				ctx,
				{ firstName: "Ola", lastName: "Nordmann", workspace: "ola.nordmann", uio: "olanor@uio.no" },
				"Arrangement",
				{ stage: "onboarding", google: "pending" },
				now,
			),
			await insertAccount(
				ctx,
				{ firstName: "Kristine", lastName: "Ås", workspace: "kristine.as", uio: "kristas@uio.no" },
				"Økonomi",
				{ stage: "onboarding", google: "pending" },
				now,
			),
		];
		await insertAccount(
			ctx,
			{ firstName: "Henrik", lastName: "Moe", workspace: "henrik.moe", uio: "henrimo@uio.no" },
			"Webgruppen",
			{ stage: "onboarding", google: "pending", lastError: STALLED_MESSAGE },
			now - 2 * HOUR_MS,
		);

		await insertAccount(
			ctx,
			{ firstName: "Lars", lastName: "Ek", workspace: "lars.ek", uio: "larsek@uio.no" },
			"Bedrift",
			{
				stage: "offboarding",
				google: "created",
				welcomeSentAt: welcomed,
				lastError: "Google svarte ikke. Prøv igjen senere.",
			},
			now - HOUR_MS,
		);
		await insertAccount(
			ctx,
			{ firstName: "Per", lastName: "Hansen", workspace: "per.hansen", uio: "perhan@uio.no" },
			"Arrangement",
			{ stage: "offboarded", google: "suspended", slackUserId: "U005", welcomeSentAt: welcomed },
			now - 3 * 24 * HOUR_MS,
		);
		await insertAccount(
			ctx,
			{ firstName: "Mia", lastName: "Strand", workspace: "mia.strand", uio: "miast@uio.no" },
			"Kommunikasjon",
			{ stage: "offboarded", google: "suspended", slackUserId: "U006", welcomeSentAt: welcomed },
			now - 5 * 24 * HOUR_MS,
		);
		await insertAccount(
			ctx,
			{ firstName: "Kristian", lastName: "Moe", workspace: "kristian.moe", uio: "krismo@uio.no" },
			"Bedrift",
			{
				stage: "offboarded",
				google: "suspended",
				slackUserId: "U009",
				slackDeactivatedAt: now - 24 * HOUR_MS,
				welcomeSentAt: welcomed,
			},
			now - 7 * 24 * HOUR_MS,
		);
		await insertAccount(
			ctx,
			{ firstName: "Hanna", lastName: "Lund", workspace: "hanna.lund", uio: "hannalu@uio.no" },
			"Økonomi",
			{
				stage: "cancelled",
				google: "created",
				lastError: "Google svarte ikke. Prøv igjen senere.",
			},
			now - 4 * HOUR_MS,
		);

		const students: Person[] = [
			{
				firstName: "Kari",
				lastName: "Nordmann",
				workspace: "kari.nordmann",
				uio: "karinor@uio.no",
			},
			{ firstName: "Magnus", lastName: "Berg", workspace: "magnus.berg", uio: "magnube@uio.no" },
			{ firstName: "Thea", lastName: "Solli", workspace: "thea.solli", uio: "theaso@uio.no" },
		];
		for (const student of students) await insertUser(ctx, student, student.uio ?? "");

		for (const accountId of pendingProvisionIds) await runJob(ctx, "provision", accountId);
	},
});
