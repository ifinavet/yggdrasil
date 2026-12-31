"use node";

import { pretty, render } from "@react-email/render";
import AvailableSeatEmail from "@workspace/emails/available-seat-email";
import FreeForAllEmail from "@workspace/emails/free-for-all-email";
import LockedOutEmail from "@workspace/emails/locked-out-email";
import PointsEmail from "@workspace/emails/point-email";
import { EVENT_CONTACT_EMAIL, POINTS_EMAIL } from "@workspace/shared/constants/contact";
import { v } from "convex/values";
import { isLocalDevelopment } from "./auth/local";
import { internalAction } from "./functions";
import { NAVET_SENDER } from "./lib/emailAddress";
import { getMidgardOrigin } from "./lib/origins";
import { transactionalEmail } from "./lib/transactionalEmail";

export const sendNewPointsEmail = internalAction({
	args: {
		participantEmail: v.string(),
		severity: v.number(),
		reason: v.string(),
	},
	handler: async (ctx, { participantEmail, severity, reason }) => {
		if (isLocalDevelopment()) return;

		const html = await pretty(
			await render(
				PointsEmail({
					severity,
					reason,
				}),
			),
		);

		await transactionalEmail.sendEmail(ctx, {
			from: `Navet <${POINTS_EMAIL}>`,
			replyTo: [EVENT_CONTACT_EMAIL],
			to: participantEmail,
			subject: "Du har fått prikk(er).",
			html,
		});
	},
});

export const sendTooManyPointsEmail = internalAction({
	args: {
		participantEmail: v.string(),
	},
	handler: async (ctx, { participantEmail }) => {
		if (isLocalDevelopment()) return;

		const html = await pretty(await render(LockedOutEmail()));

		await transactionalEmail.sendEmail(ctx, {
			from: `Navet <${POINTS_EMAIL}>`,
			replyTo: [EVENT_CONTACT_EMAIL],
			to: participantEmail,
			subject: "Du har fått for mange prikker.",
			html,
		});
	},
});

export const sendAvailableSeatEmail = internalAction({
	args: {
		participantEmail: v.string(),
		eventId: v.id("events"),
		eventTitle: v.string(),
		registrationId: v.id("registrations"),
	},
	handler: async (ctx, { participantEmail, eventId, eventTitle, registrationId }) => {
		if (isLocalDevelopment()) return;

		const url = `${getMidgardOrigin()}/events/${eventId}/registration/${registrationId}`;

		const html = await pretty(
			await render(
				AvailableSeatEmail({
					event: eventTitle,
					url,
				}),
			),
		);

		await transactionalEmail.sendEmail(ctx, {
			from: NAVET_SENDER,
			replyTo: [EVENT_CONTACT_EMAIL],
			to: participantEmail,
			subject: `Godta plass på ${eventTitle}`,
			html,
		});
	},
});

export const sendOpenSeatEmail = internalAction({
	args: {
		participantEmail: v.string(),
		eventId: v.id("events"),
		eventTitle: v.string(),
		availableSeats: v.number(),
	},
	handler: async (ctx, { participantEmail, eventId, eventTitle, availableSeats }) => {
		if (isLocalDevelopment()) return;

		const url = `${getMidgardOrigin()}/events/${eventId}`;

		const html = await pretty(
			await render(
				FreeForAllEmail({
					event: eventTitle,
					url,
					availableSeats,
				}),
			),
		);

		await transactionalEmail.sendEmail(ctx, {
			from: NAVET_SENDER,
			replyTo: [EVENT_CONTACT_EMAIL],
			to: participantEmail,
			subject: `Det er ${availableSeats} ledige plasser, første mann til mølla!`,
			html,
		});
	},
});

export { sendNewPointsEmail as sendGottenPointsEmail, sendOpenSeatEmail as sendFreeForAll };
