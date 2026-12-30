import { getFunctionName } from "convex/server";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PendingOfferBanner from "./pending-offer-banner";

const state = vi.hoisted(() => ({ signedIn: false, data: {} as Record<string, unknown> }));

vi.mock("@workspace/auth/convex", () => ({
	Authenticated: ({ children }: { children: ReactNode }) => (state.signedIn ? children : null),
	Unauthenticated: ({ children }: { children: ReactNode }) => (state.signedIn ? null : children),
}));
vi.mock("convex/react", () => ({
	useQuery: (query: Parameters<typeof getFunctionName>[0]) => state.data[getFunctionName(query)],
}));

const WINDOW = "admissions/queries:openApplicationWindow";
const CONTEXT = "admissions/queries:applicationContext";
const OFFERS = "events/registrations/queries:listPendingOffers";
const JOIN = "Bli med i Navet!";
const MANAGE = "Du har søkt om å bli med i Navet";
const period = { applicationStartAt: 0, applicationEndAt: 1, hidden: false };

function render(signedIn: boolean, data: Record<string, unknown>) {
	Object.assign(state, { signedIn, data });
	return renderToStaticMarkup(<PendingOfferBanner />);
}

beforeEach(() => {
	Object.assign(state, { signedIn: false, data: {} });
});

describe("admissions banner", () => {
	it.each([
		["a visitor while applications are open", false, { [WINDOW]: period }, JOIN],
		[
			"a student while applications are open",
			true,
			{ [CONTEXT]: { period, isOpen: true, application: null } },
			JOIN,
		],
		[
			"a student with a draft",
			true,
			{ [CONTEXT]: { period, isOpen: true, application: { status: "draft" } } },
			JOIN,
		],
		[
			"an applicant after the deadline",
			true,
			{ [CONTEXT]: { period, isOpen: false, application: { status: "submitted" } } },
			MANAGE,
		],
	])("greets %s", (_, signedIn, data, heading) => {
		const html = render(signedIn, data);

		expect(html.match(/<h2[^>]*>([^<]*)/)?.[1]).toBe(heading);
		expect(html).toMatch(/href="[^"]*\/admissions"/);
	});

	it.each([
		["a visitor outside the application window", false, { [WINDOW]: null }],
		["a student before the data has loaded", true, {}],
		[
			"a student when applications are closed",
			true,
			{ [CONTEXT]: { period, isOpen: false, application: null } },
		],
		[
			"a student when the period is hidden",
			true,
			{ [CONTEXT]: { period: { ...period, hidden: true }, isOpen: true, application: null } },
		],
	])("shows nothing to %s", (_, signedIn, data) => {
		expect(render(signedIn, data)).toBe("");
	});
});

describe("pending offers", () => {
	const offer = {
		registrationId: "registration1",
		eventId: "event1",
		title: "Bedpres med Acme",
		answerBy: Date.UTC(2027, 0, 15, 8),
	};

	it("shows one status note with an answer link per offer", () => {
		const html = render(true, {
			[OFFERS]: [offer, { ...offer, registrationId: "registration2", title: "Kurs" }],
		});

		expect(html.match(/role="status"/g)).toHaveLength(2);
		expect(html).toContain(
			"Du har fått tilbud om plass på Bedpres med Acme. Svar innen fredag 15. januar, 09:00.",
		);
		expect(html).toContain('href="/events/event1/registration/registration1"');
		expect(html).toContain('href="/events/event1/registration/registration2"');
	});

	it.each([undefined, []])("shows nothing when the offers are %o", (offers) => {
		expect(render(true, { [OFFERS]: offers })).toBe("");
	});
});
