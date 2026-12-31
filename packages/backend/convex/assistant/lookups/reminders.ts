import { internal } from "../../_generated/api";
import { defineLookup, type Lookup, noInput } from "./define";

export const reminders: Lookup = defineLookup({
	description:
		"Hent påminnelsene brukeren har lagt inn til seg selv, og om varsler om frister er på (hasDeadlineNotices). reminderId bruker du bare i handlinger, og skriver den aldri i svaret.",
	input: noInput,
	find: async (ctx, _input, isChannel) =>
		isChannel
			? "Påminnelsene er personlige. Be brukeren spørre i en direktemelding."
			: {
					title: "Påminnelsene dine",
					path: "/",
					data: await ctx.runQuery(internal.assistant.reminders.list, {}),
					isRestricted: true,
				},
});
