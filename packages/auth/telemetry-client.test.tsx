// @vitest-environment jsdom
import { usePostHog } from "posthog-js/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "./client";
import { PostHogPageView } from "./telemetry-client";

vi.mock("@sentry/nextjs", () => ({ captureRouterTransitionStart: vi.fn() }));
vi.mock("next/navigation", () => ({
	usePathname: () => "/events",
	useSearchParams: () => new URLSearchParams(),
}));
vi.mock("posthog-js/react", () => ({ usePostHog: vi.fn() }));
vi.mock("./client", () => ({ useAuth: vi.fn() }));

const posthog = {
	capture: vi.fn(),
	identify: vi.fn(),
	reset: vi.fn(),
	get_distinct_id: vi.fn(),
	_isIdentified: vi.fn(),
};

describe("PostHogPageView", () => {
	let root: Root;

	beforeEach(() => {
		Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
		vi.resetAllMocks();
		vi.mocked(usePostHog).mockReturnValue(posthog as never);
		root = createRoot(document.createElement("div"));
	});

	afterEach(() => act(async () => root.unmount()));

	const render = (auth: object) => {
		vi.mocked(useAuth).mockReturnValue(auth as never);
		return act(async () => root.render(<PostHogPageView site="midgard" />));
	};

	it("identifies a signed-in user by id only", async () => {
		posthog.get_distinct_id.mockReturnValue("anonymous");
		await render({ isLoaded: true, isSignedIn: true, userId: "user_1" });
		expect(posthog.identify.mock.calls).toEqual([["user_1", { site: "midgard" }]]);
	});

	it.each([
		["already identified", { isLoaded: true, isSignedIn: true, userId: "user_1" }],
		["still loading", { isLoaded: false }],
		["signed out", { isLoaded: true, isSignedIn: false }],
	])("skips identify when %s", async (_state, auth) => {
		posthog.get_distinct_id.mockReturnValue("user_1");
		await render(auth);
		expect(posthog.identify).not.toHaveBeenCalled();
	});

	it("resets an identified user after sign-out", async () => {
		posthog._isIdentified.mockReturnValue(true);
		await render({ isLoaded: true, isSignedIn: false });
		expect(posthog.reset).toHaveBeenCalledOnce();
	});
});
