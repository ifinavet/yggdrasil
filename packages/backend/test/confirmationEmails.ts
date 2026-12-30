import type { EmailId, SendEmailOptions } from "@convex-dev/resend";
import { vi } from "vitest";
import { transactionalEmail } from "../convex/lib/transactionalEmail";

export function mockEmailSending() {
	return vi.spyOn(transactionalEmail, "sendEmail").mockResolvedValue("email-id" as EmailId);
}

export function collectEmails(spy: ReturnType<typeof mockEmailSending>) {
	return spy.mock.calls.map((call) => (call as unknown as [unknown, SendEmailOptions])[1]);
}

export function extractToken(html: string | undefined) {
	const token = html?.match(/bekreft#token=([\w-]+)/)?.[1];
	if (!token) throw new Error("No confirmation link in the email");
	return token;
}
