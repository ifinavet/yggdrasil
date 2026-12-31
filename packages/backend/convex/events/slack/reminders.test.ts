import { describe, expect, it } from "vitest";
import type { Doc } from "../../_generated/dataModel";
import { defineReminder, type ReminderInput } from "./reminders";

const event = { _id: "event", eventStart: 1_000 } as unknown as Doc<"events">;
const buildReminderInput = (now: number): ReminderInput =>
	({ ctx: {}, event, campaign: null, now }) as unknown as ReminderInput;

const first = { at: 100, until: 150, text: (count: number) => `first ${count}` };
const last = { id: "last", at: 300, until: 400, text: (count: number) => `last ${count}` };
const steps = [first, { id: "second", at: 200, text: (count: number) => `second ${count}` }, last];
const buildReminder = (stepList = steps, facts: number | null = 3) =>
	defineReminder<number>({
		name: "chain",
		audience: "leads",
		isScolding: true,
		steps: () => stepList,
		facts: () => facts,
	});

describe("defineReminder", () => {
	it("sends the latest started step until it ends or the next step starts", async () => {
		const reminder = buildReminder();
		const findDueKey = async (now: number) =>
			(await reminder.findDueNotice(buildReminderInput(now)))?.key ?? null;
		expect(await findDueKey(99)).toBeNull();
		expect(await findDueKey(100)).toBe("chain");
		expect(await findDueKey(150)).toBeNull();
		expect(await findDueKey(200)).toBe("chain:second");
		expect(await findDueKey(299)).toBe("chain:second");
		expect(await findDueKey(300)).toBe("chain:last");
		expect(await findDueKey(400)).toBeNull();
	});

	it("returns the step text, schedule and recipients", async () => {
		expect(await buildReminder().findDueNotice(buildReminderInput(250))).toEqual({
			key: "chain:second",
			at: 200,
			text: "second 3",
			audience: "leads",
			isScolding: true,
		});
	});

	it("sends nothing when the facts say there is nothing to do", async () => {
		expect(await buildReminder(steps, null).findDueNotice(buildReminderInput(250))).toBeNull();
	});

	it("keeps the other steps' keys and texts when a step is removed", async () => {
		const reminder = buildReminder([first, last]);
		expect((await reminder.findDueNotice(buildReminderInput(100)))?.key).toBe("chain");
		expect(await reminder.findDueNotice(buildReminderInput(250))).toBeNull();
		expect(await reminder.findDueNotice(buildReminderInput(300))).toMatchObject({
			key: "chain:last",
			text: "last 3",
		});
	});

	it("defaults to all organizers without scolding", async () => {
		const reminder = defineReminder({
			name: "plain",
			audience: "organizers",
			steps: () => [{ at: 0, text: () => "hi" }],
		});
		expect(await reminder.findDueNotice(buildReminderInput(10))).toMatchObject({
			key: "plain",
			isScolding: false,
		});
	});
});
