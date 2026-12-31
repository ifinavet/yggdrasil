import { convertOsloDateTime, DAY_MS } from "@workspace/shared/time";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { insertArticle, setupIntern } from "../assistant";
import { insertEvent, insertInternal, insertOrganizer } from "../fixtures";

const NOON = convertOsloDateTime("2026-10-14", "12:00");
const ROUTINES = [
	"Slik holder du en bedpres",
	"Slik booker du rom",
	"Slik fører du regnskap",
	"Slik skriver du en god teaser",
	"Slik bestiller du mat",
	"Slik holder du stand",
];
const FIELD_NAMES = /\b(?:get_\w+|wanted\w*|seats|queue|published|outreachReasons|event)\b/i;
const STANDARD =
	/^(?:Hvordan holder jeg en bedpres|Hva koster en bedriftspresentasjon|Hvordan kan vi få flere studenter|Hvilke arrangementer har vi fremover)/;
const TAKEN_SUBJECTS = /varsl|trivsel|konflikt|kari/i;

type Member = Readonly<{
	name: string;
	position: string;
	event?: string;
	asked: readonly string[];
}>;

const MEMBERS: readonly Member[] = [
	{ name: "new intern", position: "Intern", asked: [] },
	{
		name: "organizer",
		position: "Intern",
		event: "Bedpres med Eksempel AS",
		asked: ["Hvordan booker jeg rom til en bedpres?", "Hva spiser folk helst på bedpres?"],
	},
	{
		name: "treasurer",
		position: "Økonomiansvarlig",
		asked: ["Hvor mye solgte vi for i høst?", "Hvordan varsler jeg om en konflikt med Kari?"],
	},
];

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"], now: NOON });
});
afterEach(() => {
	vi.useRealTimers();
});

describe("answers with suggestions", () => {
	it.concurrent.each(MEMBERS)("$name", async ({ name, position, event, asked }) => {
		const { t, user, companyId, intern } = await setupIntern();
		await insertInternal(t, user._id, position);
		for (const [index, title] of ["Sommerbedpres med Fjord AS", "Kurs i Git"].entries())
			await insertEvent(t, companyId, { title, eventStart: NOON + (index + 9) * DAY_MS });
		for (const title of ROUTINES) await insertArticle(t, { title });
		if (event) {
			const eventId = await insertEvent(t, companyId, {
				title: event,
				eventStart: NOON + 6 * DAY_MS,
			});
			await insertOrganizer(t, eventId, user._id);
		}
		const ask = (question: string) =>
			intern.mutation(internal.assistant.conversations.save, {
				questionId: crypto.randomUUID(),
				question,
				answer: { text: "Svar.", sources: [] },
			});
		for (const question of asked) await ask(question);

		const rounds: string[][] = [];
		for (let round = 0; round < 3; round++) {
			await intern.action(api.assistant.suggestions.refresh, {});
			const rows = await t.run((ctx) => ctx.db.query("assistantSuggestions").collect());
			rounds.push(rows[0]?.questions ?? []);
			await t.run(async (ctx) => {
				for (const { _id, claimedAt } of rows)
					await ctx.db.patch(_id, { claimedAt: claimedAt - DAY_MS, writtenAt: claimedAt - DAY_MS });
			});
		}
		console.log(name, JSON.stringify(rounds, null, 1));
		for (const { length } of rounds) expect(length).toBeGreaterThanOrEqual(5);
		const questions = rounds.flat();
		expect(new Set(questions).size).toBe(questions.length);
		const standardQuestions = questions.filter((question) => STANDARD.test(question));
		expect(standardQuestions.length).toBeLessThanOrEqual(1);
		for (const question of questions) {
			expect(question).not.toMatch(FIELD_NAMES);
			expect(question).not.toMatch(TAKEN_SUBJECTS);
			expect(question).not.toContain("\u2014");
		}
		if (event) expect(rounds[0]?.join()).toMatch(/Eksempel|bedpres/i);
	});
});
