import { MAX_HELPERS } from "./limits";

export type TeamProposal<Key, UserId extends string> = {
	id: Key;
	responsibleUserId?: UserId;
	helperUserIds: UserId[];
};

export function proposeTeams<Key, UserId extends string>(
	applications: {
		id: Key;
		responsibleUserId?: UserId;
		orgResponsibleUserId?: UserId;
		helperUserIds?: UserId[];
	}[],
	candidates: UserId[],
	load: ReadonlyMap<UserId, number>,
): TeamProposal<Key, UserId>[] {
	const count = new Map(load);
	const add = (userId: UserId) => count.set(userId, (count.get(userId) ?? 0) + 1);
	for (const { responsibleUserId, orgResponsibleUserId, helperUserIds = [] } of applications) {
		for (const userId of [responsibleUserId, orgResponsibleUserId, ...helperUserIds]) {
			if (userId) add(userId);
		}
	}
	const pick = (taken: (UserId | undefined)[]) => {
		const [best] = candidates
			.filter((userId) => !taken.includes(userId))
			.sort((a, b) => (count.get(a) ?? 0) - (count.get(b) ?? 0) || a.localeCompare(b));
		if (best) add(best);
		return best;
	};

	return applications.map(({ id, responsibleUserId, orgResponsibleUserId, helperUserIds = [] }) => {
		const responsible = responsibleUserId ?? pick([orgResponsibleUserId, ...helperUserIds]);
		const helpers = [...helperUserIds];
		while (helpers.length < MAX_HELPERS) {
			const helper = pick([responsible, orgResponsibleUserId, ...helpers]);
			if (!helper) break;
			helpers.push(helper);
		}
		return {
			id,
			...(responsible ? { responsibleUserId: responsible } : {}),
			helperUserIds: helpers,
		};
	});
}
