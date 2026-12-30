import { v } from "convex/values";
import {
	type AccessRole,
	findLinkedUserId,
	getAccessRole,
	internalRoles,
	requireRole,
} from "../auth/accessRights";
import { internalQuery, type QueryCtx } from "../functions";
import { getPlanRights } from "../semesterPlanning/access";
import { formatFullName, hasName } from "../users/names";
import { MAX_INTERNAL_GROUPS } from "../users/organization/groups";
import { loadHeldPosition } from "../users/organization/heldPosition";
import { findCallerInternal } from "../users/organization/helper";
import { findGroupName } from "../users/organization/membership";

const ACCESS_LABELS: Record<AccessRole, string> = {
	"super-admin": "superadministrator",
	admin: "administrator",
	editor: "redaktør",
	internal: "vanlig intern tilgang",
};

export const CALLER_RULES = `Slik bruker du opplysningene om brukeren:
- Etter reglene får du hvem som spør: navn, verv (position), gruppene brukeren er med i eller leder, tilgang i Bifrost (access) og om brukeren kan planlegge semesteret (canPlanSemester). De er hentet fra Bifrost nå, og «jeg», «meg» og «min» i spørsmålet er denne personen. Vervet «Intern» betyr at brukeren ikke sitter i styret. Det som mangler, er ikke registrert i Bifrost.
- Bruk dem til å velge den delen av svaret som gjelder brukeren, for eksempel stegene for vervet. Ikke skriv at du har valgt, eller hvorfor.
- Skriv aldri brukerens navn, verv, gruppe eller tilgang, og hils aldri med navn, med mindre spørsmålet handler om det eller ikke kan besvares uten. Administratorene kan lese svaret uten å få vite hvem som spurte.
- Spør brukeren om ansvaret sitt, søker du med navnet på vervet og gruppene og leser det du finner, før du svarer. Dikt aldri opp ansvar. Sier kildene ikke hva vervet eller gruppen gjør, sier du det.
- Spør brukeren om oppgavene sine eller hva som må gjøres nå, henter du get_event_tasks uten event, og søker med vervet når det kan gi flere oppgaver.
- Opplysningene gir ingen tilgang. Verktøyene avgjør hva brukeren får se og gjøre.`;

const callerProfile = v.object({
	name: v.optional(v.string()),
	position: v.optional(v.string()),
	groups: v.array(
		v.object({
			name: v.string(),
			description: v.optional(v.string()),
			isMember: v.boolean(),
			isLeader: v.boolean(),
		}),
	),
	access: v.string(),
	canPlanSemester: v.boolean(),
});

export async function loadCaller(ctx: QueryCtx) {
	const user = await requireRole(ctx, internalRoles);
	const [member, linkedUserId, role, { canPlan }, liveGroups] = await Promise.all([
		findCallerInternal(ctx, user._id),
		findLinkedUserId(ctx, user._id),
		getAccessRole(ctx, user._id),
		getPlanRights(ctx, user._id),
		ctx.db.query("internalGroups").withIndex("by_name").take(MAX_INTERNAL_GROUPS),
	]);
	const position = member && (await loadHeldPosition(ctx, member));
	const groupName = member && (await findGroupName(ctx, member));
	const groups = liveGroups
		.map(({ _id, name, description, leader }) => ({
			name,
			description: description || undefined,
			isMember: _id === member?.groupId,
			isLeader: leader === user._id || leader === linkedUserId,
		}))
		.filter(({ isMember, isLeader }) => isMember || isLeader);
	if (groupName && !groups.some(({ isMember }) => isMember))
		groups.push({ name: groupName, description: undefined, isMember: true, isLeader: false });
	return {
		userId: user._id,
		profile: {
			name: hasName(user) ? formatFullName(user) : undefined,
			position: position?.name,
			groups,
			access: ACCESS_LABELS[role ?? "internal"],
			canPlanSemester: canPlan,
		},
	};
}

export const load = internalQuery({
	args: {},
	returns: v.object({ userId: v.id("users"), profile: callerProfile }),
	handler: loadCaller,
});
