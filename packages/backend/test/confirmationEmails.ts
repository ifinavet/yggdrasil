import type { EmailId, SendEmailOptions } from "@convex-dev/resend";
import { vi } from "vitest";
import { trackedEmail } from "../convex/lib/trackedEmail";
import { transactionalEmail } from "../convex/lib/transactionalEmail";

export function mockEmailSending() {
	const sendEmail = vi.fn((_ctx: unknown, { idempotencyKey }: SendEmailOptions) =>
		Promise.resolve((idempotencyKey ?? crypto.randomUUID()) as EmailId),
	);
	for (const client of [transactionalEmail, trackedEmail])
		vi.spyOn(client, "sendEmail").mockImplementation(
			sendEmail as unknown as typeof client.sendEmail,
		);
	return sendEmail;
}

export function collectEmails(spy: ReturnType<typeof mockEmailSending>) {
	return spy.mock.calls.map(([, email]) => email);
}

export function extractToken(html: string | undefined) {
	const token = html?.match(/bekreft#token=([\w-]+)/)?.[1];
	if (!token) throw new Error("No confirmation link in the email");
	return token;
}
