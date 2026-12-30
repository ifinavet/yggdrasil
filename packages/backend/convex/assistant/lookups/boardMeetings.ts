import { pick } from "convex-helpers";
import { api } from "../../_generated/api";
import { defineLookup, type Lookup, noInput } from "./define";

const MAX_PAST_MEETINGS = 5;
const ACCESS_NOTICE = "Bare styret har tilgang til styremøtene i Bifrost.";

export const boardMeetings: Lookup = defineLookup({
	description:
		"Hent styremøtene i Bifrost: dato, klokkeslett, rom og referent. Det som ble sagt på møtene, står i dokumentene.",
	input: noInput,
	find: async (ctx) => {
		const source = { title: "Styremøter", path: "/meetings" };
		if (!(await ctx.runQuery(api.boardMeetings.access.canManage, {})))
			return { ...source, data: ACCESS_NOTICE };
		const { upcoming, past, board } = await ctx.runQuery(api.boardMeetings.meetings.list, {});
		const pickDetails = (meeting: (typeof upcoming)[number]) =>
			pick(meeting, ["date", "time", "room", "secretary", "status", "collision"]);
		return {
			...source,
			data: {
				upcoming: upcoming.map(pickDetails),
				past: past.slice(0, MAX_PAST_MEETINGS).map(pickDetails),
				board: board.map(({ name }) => name),
			},
		};
	},
});
