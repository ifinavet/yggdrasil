import { ACCESS_RIGHT_LABELS } from "@workspace/shared/constants";
import { v } from "convex/values";
import { type AccessRole, getAccessRole, internalRoles, requireRole } from "../auth/accessRights";
import { internalQuery, type QueryCtx } from "../functions";
import { listSenders } from "../mail/senders";
import { getPlanRights } from "../semesterPlanning/access";
import { formatFullName, hasName } from "../users/names";
import { listUserGroups } from "../users/organization/groups";
import { loadHeldPosition } from "../users/organization/heldPosition";
import { findCallerInternal } from "../users/organization/helper";
import { findGroupName } from "../users/organization/membership";

const ACCESS_LABELS: Record<AccessRole, string> = {
	...ACCESS_RIGHT_LABELS,
	internal: "vanlig intern tilgang",
};

export const CALLER_RULES = `Slik bruker du opplysningene om brukeren:
- Etter reglene får du hvem som spør: navn, verv (position), gruppene brukeren er med i eller leder, tilgang i Bifrost (access) og om brukeren kan planlegge semesteret (canPlanSemester). De er hentet fra Bifrost nå, og «jeg», «meg» og «min» i spørsmålet er denne personen. Vervet «Intern» betyr at brukeren ikke sitter i styret. Det som mangler, er ikke registrert i Bifrost.
- Har en rutine steg for flere verv, skriver du bare stegene som gjelder brukeren, og utelater de andre vervenes steg helt. Ikke skriv at du har valgt, eller hvorfor.
- Administratorene kan lese svaret uten å få vite hvem som spurte. Navnet, vervet, gruppen og tilgangen til brukeren skal derfor aldri stå i svaret, heller ikke i en innledning som «Som …» eller i en parentes. Skriv bare steget: «Send fakturaen til bedriften åtte dager før.» Unntaket er når spørsmålet handler om dem eller ikke kan besvares uten.
- Spør brukeren om ansvaret sitt, søker du med navnet på vervet og gruppene og leser det du finner, før du svarer. Dikt aldri opp ansvar. Sier kildene ikke hva vervet eller gruppen gjør, sier du bare det, uten å nevne hva et slikt verv pleier å gjøre.
- Opplysningene gir ingen tilgang. Verktøyene avgjør hva brukeren får se og gjøre.`;

export const callerProfile = v.object({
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
	emailSenders: v.array(v.string()),
});

export async function loadCaller(ctx: QueryCtx) {
	const user = await requireRole(ctx, internalRoles);
	const [member, role, { canPlan }, senders] = await Promise.all([
		findCallerInternal(ctx, user._id),
		getAccessRole(ctx, user._id),
		getPlanRights(ctx, user._id),
		listSenders(ctx, user),
	]);
	const position = member && (await loadHeldPosition(ctx, member));
	const groupName = member && (await findGroupName(ctx, member));
	const groups = (await listUserGroups(ctx, user._id, member)).map(
		({ name, description, isMember, isLeader }) => ({
			name,
			description: description || undefined,
			isMember,
			isLeader,
		}),
	);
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
			emailSenders: senders.map(({ address }) => address),
		},
	};
}

export const load = internalQuery({
	args: {},
	returns: v.object({ userId: v.id("users"), profile: callerProfile }),
	handler: loadCaller,
});
