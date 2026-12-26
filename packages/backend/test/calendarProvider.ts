import { vi } from "vitest";

export const GOOGLE_CONFIG = {
	serviceAccountEmail: "service@example.test",
	privateKey: "test-key",
	adminEmail: "admin@ifinavet.no",
	domain: "ifinavet.no",
};

export function calendarProvider() {
	return {
		listCalendars: vi.fn(),
		freeBusy: vi.fn(),
		listEvents: vi.fn(),
		getEvent: vi.fn(),
		upsertEvent: vi.fn(),
		cancelEvent: vi.fn(),
	};
}
