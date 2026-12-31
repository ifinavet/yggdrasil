import { convertOsloDateTime, DAY_MS } from "@workspace/shared/time";
import { ConvexError } from "convex/values";
import { z } from "zod";
import { getCurrentUserOrThrow } from "../../auth/currentUser";
import {
	createReminder,
	hasDeadlineNotices,
	listReminders,
	MAX_REMINDERS,
	removeReminder,
	requireSlackUserId,
	setDeadlineNotices as saveDeadlineNotices,
} from "../reminders";
import {
	type Action,
	allowInternals,
	buildTextInput,
	dateInput,
	defineAction,
	filterByName,
	listValues,
	requireMatch,
	timeInput,
} from "./define";
import { formatDateTime } from "./targets";

const MAX_DAYS_AHEAD = 366;
const REMINDER_PATH = "/";

export const create: Action = defineAction({
	isPrivate: true,
	description:
		"Lag en påminnelse til brukeren selv. Den kommer som en direktemelding på Slack. Sier brukeren bare dagen, bruker du klokken 09:00.",
	input: z.object({
		text: buildTextInput(500).describe(
			"Det brukeren vil bli minnet på, skrevet så det kan leses alene.",
		),
		date: dateInput,
		time: timeInput.default("09:00"),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { text, date, time }) => {
		const { _id: userId } = await getCurrentUserOrThrow(ctx);
		const remindAt = convertOsloDateTime(date, time);
		if (remindAt <= Date.now()) throw new ConvexError("Velg et tidspunkt frem i tid.");
		if (remindAt > Date.now() + MAX_DAYS_AHEAD * DAY_MS)
			throw new ConvexError("Påminnelsen kan være høyst ett år frem i tid.");
		await requireSlackUserId(ctx, userId);
		if ((await listReminders(ctx, userId)).length >= MAX_REMINDERS)
			throw new ConvexError(`Brukeren har allerede ${MAX_REMINDERS} påminnelser. Slett en først.`);
		return {
			title: "Ny påminnelse på Slack",
			changes: listValues({ Påminnelse: text, Når: formatDateTime(remindAt) }),
			path: REMINDER_PATH,
			save: () => createReminder(ctx, { userId, text, remindAt }),
		};
	},
});

export const remove: Action = defineAction({
	isPrivate: true,
	destructiveLabel: "Slett",
	description: "Slett en påminnelse brukeren har lagt inn.",
	input: z.object({
		text: buildTextInput(500).describe("Teksten slik den står i get_reminders."),
		reminderId: buildTextInput(100)
			.optional()
			.describe("reminderId fra get_reminders. Bruk den når flere har samme tekst."),
	}),
	isAllowed: allowInternals,
	plan: async (ctx, { text, reminderId }) => {
		const { _id: userId } = await getCurrentUserOrThrow(ctx);
		const reminders = await listReminders(ctx, userId);
		const reminder = requireMatch(
			reminderId
				? reminders.filter(({ _id }) => _id === reminderId)
				: filterByName(reminders, (entry) => [entry.text], text),
			(entry) => `${entry.text}, ${formatDateTime(entry.remindAt)}, reminderId ${entry._id}`,
			"Fant ikke påminnelsen. Se dem i get_reminders.",
		);
		return {
			title: "Slett påminnelse",
			changes: listValues({ Påminnelse: reminder.text, Når: formatDateTime(reminder.remindAt) }),
			path: REMINDER_PATH,
			save: () => removeReminder(ctx, reminder._id),
		};
	},
});

export const setDeadlineNotices: Action = defineAction({
	description:
		"Slå på eller av varsler om frister til brukeren selv. Når de er på, får brukeren en direktemelding på Slack om morgenen når noe på sjekklisten til arrangementene brukeren er ansvarlig for, har frist i dag eller i morgen.",
	input: z.object({ isEnabled: z.boolean() }),
	isAllowed: allowInternals,
	plan: async (ctx, { isEnabled }) => {
		const { _id: userId } = await getCurrentUserOrThrow(ctx);
		if (isEnabled) await requireSlackUserId(ctx, userId);
		return {
			title: `Slå ${isEnabled ? "på" : "av"} varsler om frister`,
			changes:
				(await hasDeadlineNotices(ctx, userId)) === isEnabled
					? []
					: [
							{
								label: "Varsler på Slack",
								to: isEnabled ? "Om morgenen når noe har frist i dag eller i morgen" : "Av",
							},
						],
			path: REMINDER_PATH,
			save: () => saveDeadlineNotices(ctx, userId, isEnabled),
		};
	},
});
