import { fetchQuery } from "convex/nextjs";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasAdminRights, hasAllRights, hasBasicRights, hasEditRights } from "./access-rights";
import { getAuthToken } from "./auth-token";

vi.mock("convex/nextjs", () => ({ fetchQuery: vi.fn() }));
vi.mock("./auth-token", () => ({ getAuthToken: vi.fn() }));

describe.each([
	["hasBasicRights", hasBasicRights, ["admin", "editor", "internal", "super-admin"]],
	["hasEditRights", hasEditRights, ["admin", "editor", "super-admin"]],
	["hasAdminRights", hasAdminRights, ["admin", "super-admin"]],
	["hasAllRights", hasAllRights, ["super-admin"]],
])("%s", (_name, hasRights, roles) => {
	beforeEach(() => vi.resetAllMocks());

	it(`asks as the caller whether they are ${roles.join(", ")}`, async () => {
		vi.mocked(getAuthToken).mockResolvedValue("token");
		vi.mocked(fetchQuery).mockResolvedValue(true);

		expect(await hasRights()).toBe(true);
		expect(fetchQuery).toHaveBeenCalledOnce();
		const [query, args, options] = vi.mocked(fetchQuery).mock.calls[0] ?? [];
		expect(query && getFunctionName(query)).toBe("auth/accessRights:checkRights");
		expect([...(args?.right ?? [])].sort()).toEqual(roles);
		expect(options).toEqual({ token: "token" });
	});

	it("passes a refusal and a missing token through", async () => {
		vi.mocked(getAuthToken).mockResolvedValue(undefined);
		vi.mocked(fetchQuery).mockResolvedValue(false);

		expect(await hasRights()).toBe(false);
		expect(vi.mocked(fetchQuery).mock.calls[0]?.[2]).toEqual({ token: undefined });
	});
});
