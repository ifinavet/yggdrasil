import { fetchQuery } from "convex/nextjs";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasAdminRights, hasAllRights, hasBasicRights, hasEditRights } from "./access-rights";
import { getAuthToken } from "./auth-token";

vi.mock("convex/nextjs", () => ({ fetchQuery: vi.fn() }));
vi.mock("./auth-token", () => ({ getAuthToken: vi.fn() }));

const ROLES = ["super-admin", "admin", "editor", "internal", null] as const;

describe.each([
	["hasBasicRights", hasBasicRights, [true, true, true, true, false]],
	["hasEditRights", hasEditRights, [true, true, true, false, false]],
	["hasAdminRights", hasAdminRights, [true, true, false, false, false]],
	["hasAllRights", hasAllRights, [true, false, false, false, false]],
])("%s", (_name, hasRights, expected) => {
	beforeEach(() => vi.resetAllMocks());

	it.each(ROLES.map((role, index) => [role, expected[index]]))("%s: %s", async (role, allowed) => {
		vi.mocked(getAuthToken).mockResolvedValue("token");
		vi.mocked(fetchQuery).mockResolvedValue(role);

		expect(await hasRights()).toBe(allowed);
		expect(fetchQuery).toHaveBeenCalledOnce();
		const [query, args, options] = vi.mocked(fetchQuery).mock.calls[0] ?? [];
		expect(query && getFunctionName(query)).toBe("auth/accessRights:currentRole");
		expect(args).toEqual({});
		expect(options).toEqual({ token: "token" });
	});

	it("missing token", async () => {
		vi.mocked(getAuthToken).mockResolvedValue(undefined);
		vi.mocked(fetchQuery).mockResolvedValue(null);

		expect(await hasRights()).toBe(false);
		expect(vi.mocked(fetchQuery).mock.calls[0]?.[2]).toEqual({ token: undefined });
	});
});
