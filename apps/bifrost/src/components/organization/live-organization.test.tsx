// @vitest-environment jsdom
import { useQuery } from "convex/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLingeringQueries } from "@/hooks/use-lingering-queries";
import { LiveOrganization } from "./live-organization";

const auth = vi.hoisted(() => ({ isAuthenticated: true }));
const refresh = vi.hoisted(() => vi.fn());

vi.mock("@workspace/auth/convex", () => ({ useConvexAuth: () => auth }));
vi.mock("convex/react", () => ({ useQuery: vi.fn() }));
vi.mock("next/navigation", () => {
	const router = { refresh };
	return { useRouter: () => router };
});
vi.mock("@/hooks/use-lingering-queries", () => ({ useLingeringQueries: vi.fn() }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
	Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
	vi.clearAllMocks();
	auth.isAuthenticated = true;
	container = document.createElement("div");
	root = createRoot(container);
});

afterEach(() => act(() => root.unmount()));

const SKELETON_TEXT = "Laster organisasjonenOrganisasjon";

type Role = Parameters<typeof LiveOrganization>[0]["role"];

const show = (role: Role, live: Role | undefined, isAdmin = false) => {
	vi.mocked(useQuery).mockReturnValue(live);
	return act(async () =>
		root.render(
			<LiveOrganization role={role} isAdmin={isAdmin}>
				members
			</LiveOrganization>,
		),
	);
};

describe("LiveOrganization", () => {
	it.each([
		["same role", "admin", "admin", true],
		["still loading", "admin", undefined, true],
		["promoted", "internal", "admin", false],
		["demoted", "super-admin", "internal", false],
		["removed", "internal", null, false],
	] as const)("%s", async (_case, role, live, visible) => {
		await show(role, live);
		expect(container.textContent).toBe(visible ? "members" : SKELETON_TEXT);
		expect(refresh).toHaveBeenCalledTimes(visible ? 0 : 1);
	});

	it("returns after refresh", async () => {
		await show("internal", "admin");
		await show("admin", "admin", true);
		expect(container.textContent).toBe("members");
		expect(refresh).toHaveBeenCalledOnce();
	});

	it("refreshes again when role changes during refresh", async () => {
		await show("internal", "admin");
		await show("internal", "super-admin");
		await show("admin", "super-admin");
		expect(refresh).toHaveBeenCalledTimes(3);
		await show("super-admin", "super-admin", true);
		expect(refresh).toHaveBeenCalledTimes(3);
		expect(container.textContent).toBe("members");
	});

	it("skips role check until signed in", async () => {
		auth.isAuthenticated = false;
		await show("admin", undefined);
		expect(vi.mocked(useQuery).mock.lastCall?.[1]).toBe("skip");
	});

	it.each([
		["member", false, 3],
		["admin", true, 6],
	] as const)("lingering queries: %s", async (_case, isAdmin, count) => {
		await show("admin", "admin", isAdmin);
		expect(vi.mocked(useLingeringQueries).mock.lastCall?.[0]).toHaveLength(count);
	});
});
