import { vi } from "vitest";

export const GOOGLE_CONFIG = {
	serviceAccountEmail: "service@example.test",
	privateKey: "test-key",
	adminEmail: "admin@ifinavet.no",
	domain: "ifinavet.no",
};

export function createCalendarProvider() {
	return {
		listCalendars: vi.fn(),
		queryBusyTimes: vi.fn(),
		listEvents: vi.fn(),
		getEvent: vi.fn(),
		upsertEvent: vi.fn(),
		cancelEvent: vi.fn(),
	};
}
