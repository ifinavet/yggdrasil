import { type EmailId, Resend } from "@convex-dev/resend";
import { MIDGARD_URL } from "@workspace/shared/constants";
import { EVENT_CONTACT_EMAIL, INFO_EMAIL, POINTS_EMAIL } from "@workspace/shared/constants/contact";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	sendAvailableSeatEmail,
	sendFreeForAll,
	sendGottenPointsEmail,
	sendTooManyPointsEmail,
} from "./emails";

const participantEmail = "ada@example.com";
const event = { eventId: "event1", eventTitle: "Bedpres med Fjordkode" };

const EMAILS = [
	{
		action: sendGottenPointsEmail,
		args: { severity: 2, reason: "Møtte ikke opp" },
		from: POINTS_EMAIL,
		subject: "Du har fått prikk(er).",
		content: "Møtte ikke opp",
	},
	{
		action: sendTooManyPointsEmail,
		args: {},
		from: POINTS_EMAIL,
		subject: "Du har fått for mange prikker.",
		content: "prikker",
	},
	{
		action: sendAvailableSeatEmail,
		args: { ...event, registrationId: "registration1" },
		from: INFO_EMAIL,
		subject: "Godta plass på Bedpres med Fjordkode",
		content: `${MIDGARD_URL}/events/event1/registration/registration1`,
	},
	{
		action: sendFreeForAll,
		args: { ...event, availableSeats: 3 },
		from: INFO_EMAIL,
		subject: "Det er 3 ledige plasser, første mann til mølla!",
		content: `${MIDGARD_URL}/events/event1`,
	},
];

type Handler = { _handler: (ctx: unknown, args: unknown) => Promise<void> };

function run(action: unknown, args: object) {
	return (action as Handler)._handler({}, { participantEmail, ...args });
}

const send = vi.spyOn(Resend.prototype, "sendEmail");

beforeEach(() => {
	send.mockReset().mockResolvedValue("email-id" as EmailId);
});

afterEach(() => {
	vi.unstubAllEnvs();
});

describe("participant emails", () => {
	it.each(EMAILS)("sends «$subject»", async ({ action, args, from, subject, content }) => {
		await run(action, args);

		expect(send).toHaveBeenCalledTimes(1);
		expect(send.mock.calls[0]?.[1]).toMatchObject({
			from: `Navet <${from}>`,
			replyTo: [EVENT_CONTACT_EMAIL],
			to: participantEmail,
			subject,
			html: expect.stringContaining(content),
		});
	});

	it.each(EMAILS)("does not send «$subject» locally", async ({ action, args }) => {
		vi.stubEnv("APP_ENV", "local");
		vi.stubEnv("CONVEX_CLOUD_URL", "http://127.0.0.1:3210");

		await run(action, args);

		expect(send).not.toHaveBeenCalled();
	});
});
